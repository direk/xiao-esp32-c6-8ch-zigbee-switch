import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {parseOtaImage, getOtaFirmware} from 'zigbee-herdsman/dist/controller/helpers/ota.js';
import {prepareDefinition} from 'zigbee-herdsman-converters';
import source from '../zigbee2mqtt/xiao-c6-8ch.mjs';

test('converter enables OTA with the unchanged model identity with 24 endpoints', () => {
    const definition = prepareDefinition(source);
    assert.deepEqual(definition.ota, {modelId: 'XIAO-C6-8CH', manufacturerName: 'DIY-XIAO'});
    assert.equal(Object.keys(definition.endpoint()).length, 24);
});

test('independent herdsman decoder validates both generated antenna containers and the application payload', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'xiao-ota-image-'));
    try {
        const app = Buffer.alloc(512, 0);
        app[0] = 0xe9; app.write('2.2.0', 48, 'ascii');
        const application = join(directory, 'application.bin');
        writeFileSync(application, app);
        const imageTypes = new Set();
        for (const antenna of ['internal', 'external', 'universal']) {
            const output = join(directory, `${antenna}.zigbee`);
            execFileSync('python3', ['scripts/ota_image.py', '--application', application,
                '--version', '2.2.0', '--antenna', antenna, '--output', output]);
            const bytes = readFileSync(output);
            const image = parseOtaImage(bytes);
            assert.equal(image.header.manufacturerCode, 0x131b);
            assert.equal(image.header.imageType, antenna === 'internal' ? 0xc600 : antenna === 'external' ? 0xc601 : 0xc602);
            assert.equal(image.header.fileVersion, 0x02020000);
            assert.equal(image.header.otaHeaderLength, 60);
            assert.equal(image.header.otaHeaderFieldControl, 4);
            assert.equal(image.header.minimumHardwareVersion, 1);
            assert.equal(image.header.maximumHardwareVersion, 1);
            assert.equal(image.header.totalImageSize, app.length + 66);
            assert.equal(image.elements.length, 1);
            assert.equal(image.elements[0].tagId, 0);
            assert.deepEqual(image.elements[0].data, app);
            const sha512 = createHash('sha512').update(bytes).digest('hex');
            assert.deepEqual(await getOtaFirmware(output, sha512), bytes);
            await assert.rejects(getOtaFirmware(output, '0'.repeat(128)));
            imageTypes.add(image.header.imageType);
        }
        assert.equal(imageTypes.size, 3, 'The antenna variants must never share an OTA imageType');
        assert.throws(() => execFileSync('python3', ['scripts/ota_image.py', '--application', application,
            '--version', '2.2.1', '--antenna', 'internal', '--output', join(directory, 'wrong.zigbee')], {stdio: 'pipe'}));
    } finally { rmSync(directory, {recursive: true, force: true}); }
});

function expectedVersion() {
    const version=/set\(PROJECT_VER "([^"]+)"\)/.exec(readFileSync('firmware/CMakeLists.txt','utf8'))[1];
    const [major,minor,patch]=version.split('.').map(Number);
    return {text:version,number:major*0x1000000+minor*0x10000+patch*0x100};
}

function checkLegacyPolicies(images) {
    const directory=mkdtempSync(join(tmpdir(),'xiao-legacy-ota-'));
    try {
        const initializers=images.map(({header:h})=>`{${h.manufacturerCode},${h.imageType},${h.fileVersion},${h.otaHeaderFieldControl},${h.minimumHardwareVersion},${h.maximumHardwareVersion},${h.totalImageSize}}`).join(',');
        const source=`#include <stddef.h>
#include <stdbool.h>
#include <stdint.h>
#include <assert.h>
#define ESP_OK 0
#define ESP_ERR_INVALID_STATE 1
#define ESP_ERR_INVALID_ARG 2
#define ESP_ZB_ZCL_STATUS_SUCCESS 0
#define XIAO_OTA_MANUFACTURER 0x131b
#define XIAO_OTA_HARDWARE_VERSION 1
#define XIAO_OTA_IMAGE_TYPE (0xc600 + XIAO_EXTERNAL_ANTENNA)
#define XIAO_OTA_FILE_VERSION 0x02030100
#define ESP_LOGI(...) ((void)0)
typedef int esp_err_t;
typedef struct {uint32_t size;} esp_partition_t;
typedef struct {uint16_t manufacturer_code,image_type;uint32_t file_version;uint16_t field_control;
    struct {uint16_t minimum_hardware_version,maximum_hardware_version;} optional;} esp_zb_ota_file_header_t;
typedef struct {struct {int status;} info;int query_status;uint16_t manufacturer_code,image_type;uint32_t file_version,image_size;} esp_zb_zcl_ota_upgrade_query_image_resp_message_t;
static bool handle_open,validated,available=true,approved;
static uint64_t restart_at;
static uint32_t offered_version,offered_size;
static uint16_t header_length;
static const esp_partition_t *esp_ota_get_next_update_partition(void *unused) {
    (void)unused;static esp_partition_t next={.size=0x180000};return &next;
}
static esp_err_t failed(esp_err_t error){return error;}
${readFileSync('tests/legacy_ota_2_3_1.h','utf8')}
int main(void) {
    struct {uint16_t manufacturer,type;uint32_t version;uint16_t control,min,max;uint32_t size;} headers[]={${initializers}};
    for(unsigned i=0;i<sizeof(headers)/sizeof(headers[0]);++i) {
        esp_zb_zcl_ota_upgrade_query_image_resp_message_t query={.info.status=0,.query_status=0,
            .manufacturer_code=headers[i].manufacturer,.image_type=headers[i].type,
            .file_version=headers[i].version,.image_size=headers[i].size};
        approved=false;
        if(headers[i].type!=XIAO_OTA_IMAGE_TYPE) {assert(query_image(&query)==ESP_ERR_INVALID_ARG);continue;}
        assert(query_image(&query)==ESP_OK && approved && offered_size==headers[i].size);
        esp_zb_ota_file_header_t header={.manufacturer_code=headers[i].manufacturer,.image_type=headers[i].type,
            .file_version=headers[i].version,.field_control=headers[i].control,
            .optional={headers[i].min,headers[i].max}};
        assert(identity_ok(&header) && header_length==60);
    }
}`;
        const file=join(directory,'legacy.c');writeFileSync(file,source);
        for(const variant of [0,1]) {
            const binary=join(directory,`legacy-${variant}`);
            execFileSync('cc',['-std=c11','-Wall','-Wextra','-Werror','-fsanitize=address,undefined',`-DXIAO_EXTERNAL_ANTENNA=${variant}`,file,'-o',binary]);
            execFileSync(binary,[],{timeout:5000});
        }
    } finally {rmSync(directory,{recursive:true,force:true});}
}

test('all three direct OTA envelopes contain the same application and are accepted by their original 2.3.1 clients', {skip:!process.env.XIAO_OTA_DIST}, async()=>{
    const directory=resolve(process.env.XIAO_OTA_DIST);
    const index=JSON.parse(readFileSync(join(directory,'ota-index.json'),'utf8'));
    assert.equal(index.length,3);
    assert.deepEqual(new Set(index.map((e)=>e.imageType)),new Set([0xc600,0xc601,0xc602]));
    const app=readFileSync(join(directory,'application.bin')), images=[];
    assert.equal(app.subarray(80,112).toString('ascii').split('\0')[0],'xiao_zigbee_8ch','legacy client requires the same ESP-IDF project name');
    for (const entry of index) {
        const bytes=await getOtaFirmware(join(directory,entry.fileName),entry.sha512);
        const image=parseOtaImage(bytes);images.push(image);
        assert.equal(image.header.manufacturerCode,0x131b);
        assert.equal(image.header.imageType,entry.imageType);
        assert.equal(image.header.fileVersion,expectedVersion().number);
        assert.equal(image.header.fileVersion,entry.fileVersion);
        assert.ok(image.header.fileVersion>0x02030100);
        assert.equal(image.header.totalImageSize,entry.fileSize);
        assert.deepEqual(image.elements[0].data,app,'headers must not select a different firmware or old antenna');
        assert.ok(entry.url.endsWith(`/v${expectedVersion().text}/${entry.fileName}`));
    }
    checkLegacyPolicies(images);
});

test('repository index offers direct updates to the same release for C600, C601 and C602', {skip:!existsSync('ota/index.json')}, async()=>{
    const index=JSON.parse(readFileSync('ota/index.json','utf8'));
    assert.equal(index.length,3);
    assert.deepEqual(new Set(index.map((e)=>e.imageType)),new Set([0xc600,0xc601,0xc602]));
    const applications=[];
    for(const entry of index) {
        const bytes=await getOtaFirmware(resolve('ota',entry.fileName),entry.sha512), image=parseOtaImage(bytes);
        assert.equal(image.header.fileVersion,expectedVersion().number);
        assert.equal(image.header.fileVersion,entry.fileVersion);
        const app=image.elements[0].data;applications.push(app);
        assert.equal(app.subarray(48,80).toString('ascii').split('\0')[0],expectedVersion().text);
        assert.ok(entry.url.endsWith(`/v${expectedVersion().text}/${entry.fileName}`));
    }
    assert.ok(applications.every((app)=>app.equals(applications[0])));
});
