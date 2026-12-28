// Keep signed and already transformed URLs byte-for-byte intact.
export function listPreview(url) {
  if (typeof url !== 'string' || !/^https:\/\/filescos\.nananobanana\.cn\/[^?#]+\.(png|jpe?g|webp)$/i.test(url)) return url
  return url + '?imageMogr2/thumbnail/384x/format/webp/quality/80'
}
