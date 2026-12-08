import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

test('antenna changes can cancel a mere OTA offer but not interrupt an actual transfer or pending upgrade',()=>{
    const directory=mkdtempSync(join(tmpdir(),'xiao-ota-policy-'));
    try {
        const source=readFileSync('firmware/main/ota_client.c','utf8');
        const start=source.indexOf('// An offer/check alone');assert.ok(start>0);
        const harness=`#include <stdbool.h>
#include <stdint.h>
#include <assert.h>
static bool handle_open, approved, validated, updates_blocked;
static uint64_t restart_at;
${source.slice(start)}
int main(void) {
    assert(!ota_client_busy());
    approved=true;assert(!ota_client_busy());
    ota_client_block_updates(true);assert(updates_blocked && !approved);
    ota_client_block_updates(false);assert(!updates_blocked);
    handle_open=true;approved=true;assert(ota_client_busy());
    ota_client_block_updates(true);assert(approved);
    handle_open=false;validated=true;assert(ota_client_busy());
    ota_client_block_updates(true);assert(approved);
    validated=false;restart_at=250;assert(ota_client_busy());
}`;
        const file=join(directory,'policy.c'),binary=join(directory,'policy');writeFileSync(file,harness);
        execFileSync('cc',['-std=c11','-Wall','-Wextra','-Werror','-fsanitize=address,undefined',file,'-o',binary]);
        execFileSync(binary,[],{timeout:5000});
    } finally {rmSync(directory,{recursive:true,force:true});}
});
