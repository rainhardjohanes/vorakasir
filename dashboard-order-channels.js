const ONLINE_TYPE = 'Ojek Online';
export const UNKNOWN_ONLINE_PLATFORM = 'Platform belum tercatat';
const text = (value, limit) => typeof value === 'string' && value.trim().length <= limit ? value.trim() : '';

/** Read only the transaction's original channel snapshot. A legacy driver /
 * tracking value may be displayed as a reference, never inferred as a platform. */
export function orderChannel(row) {
  const type = text(row?.order_type, 250) || text(row?.table_type, 250);
  const online = type.replace(/[\s_-]+/g, '').toLowerCase() === 'ojekonline';
  if (!online) return { type, online: false, platformId: '', platform: '', reference: '' };
  const snapshot = row?.ojek_online;
  const platformId = text(snapshot?.platform_id, 250);
  const platform = text(snapshot?.platform_name, 120);
  const knownPlatform = !!(platformId && platform);
  return {
    type: ONLINE_TYPE,
    online: true,
    platformId: knownPlatform ? platformId : '',
    platform: knownPlatform ? platform : '',
    reference: text(snapshot?.reference, 250) || text(row?.ojek_code, 250),
  };
}

export const onlinePlatformLabel = channel => channel.online ? channel.platform || UNKNOWN_ONLINE_PLATFORM : '';
export const orderChannelExport = row => {
  const channel = orderChannel(row);
  return [channel.type, onlinePlatformLabel(channel), channel.reference];
};
