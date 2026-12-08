// SPDX-License-Identifier: MIT
#pragma once
#include <stdbool.h>
#include <stdint.h>

typedef struct {uint8_t active, selected;bool pending;uint64_t restart_at;} antenna_state_t;
typedef enum {ANTENNA_OK, ANTENNA_INVALID, ANTENNA_BUSY, ANTENNA_STORAGE} antenna_result_t;
// Without a runtime setting (including an upgrade from 2.3.1), always select internal.
bool antenna_restore(antenna_state_t *state,bool stored,uint8_t value,
                     bool (*save)(void *,uint8_t),void *context);
antenna_result_t antenna_request(antenna_state_t *state,uint8_t value,uint64_t now,bool busy,
                                bool (*save)(void *,uint8_t),void *context);
bool antenna_restart_due(const antenna_state_t *state,uint64_t now);
