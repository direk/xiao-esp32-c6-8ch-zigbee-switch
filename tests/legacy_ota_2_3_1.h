// SPDX-License-Identifier: MIT
// Unmodified identity_ok/query_image functions from published v2.3.1.
// Test fixture only: proves compatibility with the OLD client, not the new C602 client.
static bool identity_ok(const esp_zb_ota_file_header_t *header) {
    if (header->manufacturer_code!=XIAO_OTA_MANUFACTURER || header->image_type!=XIAO_OTA_IMAGE_TYPE ||
        header->file_version!=offered_version || (header->field_control & ~4U)) return false;
    header_length=(header->field_control & 4) ? 60 : 56;
    return !(header->field_control & 4) ||
        (header->optional.minimum_hardware_version<=XIAO_OTA_HARDWARE_VERSION &&
         header->optional.maximum_hardware_version>=XIAO_OTA_HARDWARE_VERSION);
}
static esp_err_t query_image(const esp_zb_zcl_ota_upgrade_query_image_resp_message_t *m) {
    if (m->info.status!=ESP_ZB_ZCL_STATUS_SUCCESS || m->query_status!=ESP_ZB_ZCL_STATUS_SUCCESS) return ESP_OK;
    if (handle_open || validated || restart_at) return ESP_ERR_INVALID_STATE;
    const esp_partition_t *next=esp_ota_get_next_update_partition(NULL);
    if (!available || !next || m->manufacturer_code!=XIAO_OTA_MANUFACTURER || m->image_type!=XIAO_OTA_IMAGE_TYPE ||
        m->file_version<=XIAO_OTA_FILE_VERSION || m->image_size<86 || m->image_size>next->size+66) return failed(ESP_ERR_INVALID_ARG);
    offered_version=m->file_version; offered_size=m->image_size; approved=true;
    ESP_LOGI(TAG,"OTA offered: version=%08lx type=%04x bytes=%lu",(unsigned long)offered_version,m->image_type,(unsigned long)offered_size);
    return ESP_OK;
}
