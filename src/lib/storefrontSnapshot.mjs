// Only public storefront fields belong in a client-side build snapshot.
const pick = (object, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(object, key)).map(key => [key, object[key]]));
const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const media = value => Array.isArray(value) ? value.map(item => pick(object(item), ['type', 'url', 'example'])) : undefined;

export function publicSnapshot(value) {
  const data = object(value);
  if (!Array.isArray(data.products) || !Array.isArray(data.iphones) || !data.settings || !Array.isArray(data.deliveryLocations)) {
    throw new Error('Public storefront snapshot is incomplete');
  }
  return {
    products: data.products.map(value => {
      const product = object(value);
      return { ...pick(product, ['id', 'name', 'category', 'unitPrice', 'image', 'inStock', 'description', 'details', 'badge', 'galleryCustomized']),
        unitCost: 0, shipping: 0, gallery: media(product.gallery),
        variants: Array.isArray(product.variants) ? product.variants.map(value => pick(object(value), ['color', 'stock', 'image'])) : [] };
    }),
    iphones: data.iphones.map(value => {
      const phone = object(value);
      return { ...pick(phone, ['id', 'name', 'condition', 'total', 'image', 'description', 'details', 'galleryCustomized']), yuanPrice: 0, zmwPrice: 0, shipping: 0, gallery: media(phone.gallery), variants: Array.isArray(phone.variants) ? phone.variants.map(value => pick(object(value), ['color', 'stock', 'image'])) : undefined };
    }),
    settings: pick(object(data.settings), ['businessName', 'tagline', 'heroTitle', 'heroSubtitle', 'location', 'phone', 'email', 'whatsapp', 'instagram', 'facebook', 'heroImage', 'aboutImage', 'accentColor', 'currency']),
    deliveryLocations: data.deliveryLocations.map(value => pick(object(value), ['id', 'name', 'fee', 'province'])),
  };
}
