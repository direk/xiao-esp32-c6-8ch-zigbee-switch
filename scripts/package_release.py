"""Package one universal application and OTA envelopes for current and legacy clients."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from build_firmware import build_all
from ota_image import make_image, index_entry, file_version

p=argparse.ArgumentParser()
p.add_argument('--idf-path',type=Path,required=True)
p.add_argument('--sync-repository-ota',action='store_true')
args=p.parse_args()
root=Path(__file__).resolve().parents[1]
version=re.search(r'set\(PROJECT_VER "([^"]+)"\)',(root/'firmware/CMakeLists.txt').read_text()).group(1)
build_all(root,args.idf_path.resolve())
release=f'xiao-8ch-v{version}'
with tempfile.TemporaryDirectory(prefix='xiao-release-') as temporary:
    out=Path(temporary)/release;out.mkdir();(out/'ota').mkdir()
    build=root/'firmware/build/universal'
    description=json.loads((build/'project_description.json').read_text())
    if description['project_version']!=version:raise SystemExit('Wrong universal version')
    def digest(path):return hashlib.sha256(path.read_bytes()).hexdigest()
    def validate_build(path, expected_version):
        data=json.loads((path/'project_description.json').read_text())
        assert data['project_version']==expected_version
        command=next(c['command'] for c in json.loads((path/'compile_commands.json').read_text()) if c['file'].endswith('/main/main.c'))
        assert f'-DXIAO_OTA_FILE_VERSION={file_version(expected_version)}U' in command
    validate_build(build,version)
    common=[('bootloader.bin','bootloader/bootloader.bin','0x0'),
            ('partition-table.bin','partition_table/partition-table.bin','0x8000'),
            ('ota-data-initial.bin','ota_data_initial.bin','0x196000')]
    for name,source,_ in common:shutil.copy2(build/source,out/name)
    shutil.copy2(build/'xiao_zigbee_8ch.bin',out/'application.bin')
    subprocess.run([sys.executable,'-m','esptool','--chip','esp32c6','merge_bin','-o',str(out/'firmware-factory.bin'),
        '--flash_mode','dio','--flash_size','4MB','--flash_freq','80m',
        '0x0',str(out/'bootloader.bin'),'0x8000',str(out/'partition-table.bin'),
        '0x10000',str(out/'application.bin'),'0x196000',str(out/'ota-data-initial.bin')],check=True)
    # All envelopes carry byte-identical universal application code. Only OTA headers differ.
    entries=[]
    application=(out/'application.bin').read_bytes()
    for target,suffix in [('universal',''),('internal','-from-internal'),('external','-from-external')]:
        name=f'{release}{suffix}.zigbee'
        data=make_image(application,version,target)
        (out/'ota'/name).write_bytes(data)
        entries.append(index_entry(data,version,target,name))
    (out/'ota/index.json').write_text(json.dumps(entries,indent=2)+'\n')
    (out/'ota/local-index.json').write_text(json.dumps([{**entry,'url':entry['fileName']} for entry in entries],indent=2)+'\n')
    if args.sync_repository_ota:shutil.copytree(out/'ota',root/'ota',dirs_exist_ok=True)
    for directory in ['zigbee2mqtt','docs','tests','scripts','.github']:
        shutil.copytree(root/directory,out/directory,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
    shutil.copytree(root/'firmware',out/'firmware',ignore=shutil.ignore_patterns('build','managed_components','sdkconfig','sdkconfig.old'))
    for name in ['.gitignore','README.md','CHANGELOG.md','LICENSE','package.json','package-lock.json']:shutil.copy2(root/name,out/name)
    notices=out/'third-party-licenses';notices.mkdir()
    shutil.copy2(args.idf_path/'LICENSE',notices/'ESP-IDF-LICENSE')
    for component in ['esp-zboss-lib','esp-zigbee-lib']:
        shutil.copy2(root/'firmware/managed_components'/f'espressif__{component}'/'LICENSE',notices/f'{component}-LICENSE')
    (notices/'README.txt').write_text('ESP-IDF 5.4.2; esp-zigbee-lib / esp-zboss-lib 1.6.9.\nSee included licenses and https://github.com/espressif/esp-idf/tree/v5.4.2\n')
    manifest={'version':version,'target':'esp32c6','board':'Seeed Studio XIAO ESP32-C6',
        'esp_idf':'5.4.2','esp_zigbee_lib':'1.6.9','esp_zboss_lib':'1.6.9',
        'converter_revision':re.search(r"version: '([^']+)'",(root/'zigbee2mqtt/xiao-c6-8ch.mjs').read_text()).group(1),
        'converter_tested_with':'zigbee-herdsman-converters 26.135.0',
        'hardware_tested':False,'hardware_boot_tested':False,'channels':8,'endpoints':24,'binding_capacity':96,
        'antenna':{'runtime_selection':True,'default':'internal','persistent':True,'restart_delay_ms':2000,
                   'legacy_selection_preserved':False},
        'ota':{'endpoint':1,'file_version':file_version(version),'image_type':0xc602,'rollback':True,
               'index':'ota/index.json','images':entries,'slots':['0x10000','0x1a0000'],
               'preserved_partitions':['nvs','zb_storage','zb_fct'],'usb_migration_required_from':'2.1.x',
               'legacy_direct_update_from':'2.3.1','payloads_identical':True},
        'uart':{'tx_gpio':16,'rx_gpio':17,'baud':115200,'format':'8N1','protocol':'ascii_buttons_v4',
                'usb_commands':True,'request_ids':'increasing_uint32','dedup_depth':16,'antenna_command':True},
        'images':[{'file':name,'offset':offset,'bytes':(out/name).stat().st_size,'sha256':digest(out/name),'hardware_boot_tested':False}
                  for name,offset in [('application.bin','0x10000'),('firmware-factory.bin','0x0')]],
        'usb_components':[{'file':name,'offset':offset,'sha256':digest(out/name)} for name,_,offset in common]}
    manifest.update({
        'routing':'per_cluster_binding_otherwise_action','binding_table_decoder':'raw_zboss_variable_records',
        'binding_priority':{'per_channel':True,'default':'ON','persistent':True,'off_behavior':'direct_control_and_action'},
        'device_services':{'identify':{'gpio':15,'active_low':True,'half_period_ms':250},
                           'diagnostics':{'endpoint':1,'cluster':'0x0b05','persistent_reset_count':True,
                                          'custom_metrics':['uptime','reset_reason','zigbee_tx_request_errors']}},
        'physical_mapping':True,'channel_gpio':[0,1,2,21,22,23,19,20],'modes':14,
        'scene_cycle':{'per_channel':True,'persistent':True,'max_scenes':16,'scene_id_range':[0,255]},
    })
    manifest['uart'].update({'endpoint_addressing':True,'endpoint_range':[1,24],'legacy_input_range':[1,8],
        'hold_timeout_ms':10000,'dedicated_task':True,'queue_depth':8,'commands_per_tick':1,
        'get_configuration':True,'reply_max_bytes':2063,'info_status':True,'receive_error_recovery':True,
        'reset':'zigbee_network_and_bindings','sessions':'per_port','logs_default':False,
        'log_control':'per_port_LOG_0_1','log_prefix':'#LOG '})
    (out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
    (out/'SHA256SUMS').write_text(''.join(f'{digest(f)}  {f.relative_to(out).as_posix()}\n' for f in sorted(out.rglob('*')) if f.is_file() and f.name!='SHA256SUMS'))
    dist=root/'dist';dist.mkdir(exist_ok=True)
    archive=dist/f'{release}.zip'
    with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED) as z:
        for f in sorted(out.rglob('*')):
            if f.is_file():z.write(f,Path(out.name)/f.relative_to(out))
    attachments=[archive.name,'manifest.json','application.bin','firmware-factory.bin','xiao-c6-8ch.mjs','ota-index.json','ota-index-local.json']
    shutil.copy2(root/'zigbee2mqtt/xiao-c6-8ch.mjs',out/'xiao-c6-8ch.mjs')
    shutil.copy2(out/'ota/index.json',out/'ota-index.json');shutil.copy2(out/'ota/local-index.json',out/'ota-index-local.json')
    attachments += [name for name,_,_ in common]+[entry['fileName'] for entry in entries]
    for name in attachments:
        if name==archive.name:continue
        source=out/'ota'/name if name.endswith('.zigbee') else out/name
        shutil.copy2(source,dist/name)
    (dist/'SHA256SUMS').write_text(''.join(f'{digest(dist/name)}  {name}\n' for name in sorted(attachments)))
    print(f'Packaged {archive}; one universal application, three direct OTA envelopes')
