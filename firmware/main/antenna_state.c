// SPDX-License-Identifier: MIT
#include "antenna_state.h"
bool antenna_restore(antenna_state_t *s,bool stored,uint8_t value,
                     bool (*save)(void *,uint8_t),void *context) {
    if(stored && value>1)return false;
    uint8_t selected=stored?value:0;
    if(!stored && (!save || !save(context,selected)))return false;
    *s=(antenna_state_t){.active=selected,.selected=selected};return true;
}
antenna_result_t antenna_request(antenna_state_t *s,uint8_t value,uint64_t now,bool busy,
                                bool (*save)(void *,uint8_t),void *context) {
    if(value>1)return ANTENNA_INVALID;
    if(busy)return ANTENNA_BUSY;
    if(value==s->selected)return ANTENNA_OK;
    if(s->pending)return ANTENNA_BUSY;
    if(!save || !save(context,value))return ANTENNA_STORAGE;
    s->selected=value;s->pending=true;s->restart_at=now+2000;return ANTENNA_OK;
}
bool antenna_restart_due(const antenna_state_t *s,uint64_t now) {
    return s->pending && now>=s->restart_at;
}
