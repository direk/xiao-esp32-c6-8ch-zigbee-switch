// SPDX-License-Identifier: MIT
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "antenna_state.h"
#include "serial_session.h"
static unsigned saves,calls;static uint8_t persisted;static bool fail,busy;
static antenna_state_t antenna;
static bool save(void *context,uint8_t value) {
    (void)context;++saves;if(fail)return false;persisted=value;return true;
}
static const char *select_antenna(void *context,uint8_t value) {
    (void)context;++calls;
    switch(antenna_request(&antenna,value,100,busy,save,NULL)) {
    case ANTENNA_OK:return NULL;
    case ANTENNA_BUSY:return "ERR BUSY";
    case ANTENNA_STORAGE:return "ERR STORAGE";
    default:return "ERR ANTENNA";
    }
}
static serial_session_t uart,usb;
static serial_input_t inputs;
static channel_config_t config[ENDPOINTS];static uint8_t priority[ENDPOINTS];
static char reply[SERIAL_WIRE_MAX];
static void request(serial_session_t *session,const char *line) {
    serial_parser_t parser={0};serial_command_t command={0};
    serial_runtime_t runtime={.antenna=antenna.active?"external":"internal",
        .antenna_selected=antenna.selected?"external":"internal",.antenna_restart_pending=antenna.pending,
        .set_antenna=select_antenna};
    for(const char *p=line;*p;++p) {
        serial_parse_result_t result=serial_parser_feed(&parser,*p,&command,reply,sizeof(reply));
        if(result==SERIAL_PARSE_COMMAND)serial_session_execute(session,&inputs,&command,100,config,priority,&runtime,NULL,NULL,reply,sizeof(reply));
    }
}
int main(void) {
    // Neither old build-time variant has an xiao_rf setting: both start internal.
    for(uint8_t old_variant=0;old_variant<2;++old_variant) {
        assert(antenna_restore(&antenna,false,old_variant,save,NULL));
        assert(!antenna.active && !persisted && !antenna.pending);
    }
    assert(!antenna_restore(&antenna,true,2,save,NULL));
    fail=true;assert(!antenna_restore(&antenna,false,0,save,NULL));fail=false;
    assert(antenna_restore(&antenna,false,0,save,NULL));
    unsigned previous=saves;
    assert(antenna_request(&antenna,0,10,false,save,NULL)==ANTENNA_OK && saves==previous);
    assert(antenna_request(&antenna,2,10,false,save,NULL)==ANTENNA_INVALID);
    assert(antenna_request(&antenna,1,10,true,save,NULL)==ANTENNA_BUSY && saves==previous);
    fail=true;assert(antenna_request(&antenna,1,10,false,save,NULL)==ANTENNA_STORAGE);
    assert(!antenna.pending && !antenna.selected);fail=false;
    request(&uart,"@42 ANTENNA EXTERNAL\n");assert(!strcmp(reply,"@42 OK ANTENNA EXTERNAL\n"));
    assert(antenna.active==0 && antenna.selected==1 && antenna.pending && persisted==1);
    previous=saves;unsigned previous_calls=calls;
    request(&uart,"@42 ANTENNA EXTERNAL\n");assert(saves==previous && calls==previous_calls);
    request(&uart,"@42 ANTENNA INTERNAL\n");assert(!strcmp(reply,"@42 ERR ID_CONFLICT\n"));
    request(&usb,"ANTENNA\n");assert(strstr(reply,"\"antenna\":\"internal\"") && strstr(reply,"\"antenna_selected\":\"external\"") && strstr(reply,"\"restart_pending\":true"));
    request(&usb,"@42 ANTENNA INTERNAL\n");assert(!strcmp(reply,"@42 ERR BUSY\n"));
    assert(!antenna_restart_due(&antenna,2099) && antenna_restart_due(&antenna,2100));
    assert(antenna_restore(&antenna,true,persisted,save,NULL)); // Reboot activates persisted external.
    assert(antenna.active==1 && !antenna.pending);
    request(&usb,"ANTENNA internal\n");assert(!strcmp(reply,"OK ANTENNA INTERNAL\n") && persisted==0);
    request(&usb,"ANTENNA BANANA\n");assert(!strcmp(reply,"ERR ANTENNA\n"));
    puts("PASS: antenna internal default for both legacy variants, persistence failures, OTA exclusion, delayed restart, UART/USB and request IDs");
}
