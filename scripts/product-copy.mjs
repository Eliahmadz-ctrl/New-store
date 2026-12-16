// Product-specific copy based on the current public catalogue. We deliberately
// avoid unverified claims about authenticity, specifications, or materials.
const fashionDetails = name => `${name} is part of our Fashion collection. Choose an available option below, and contact us if you would like more information before ordering.`;
const accessoryDetails = name => `${name} is part of our Accessories collection. Choose an available option below, and contact us if you would like more information before ordering.`;
const genericDetails = (name, category) => `${name} is part of our ${category} collection. Choose an available option below, and contact us if you would like more information before ordering.`;
const jerseyOld = 'Authentic-style sports jerseys. Breathable match-day quality.';
const jerseyDetails = fashionDetails('Sports Jersey');

export const productUpdates = [
  ['product-1797378388121-eb17e', 'Liverpool Authentic Jerseys Copy', jerseyOld, jerseyDetails,
    'Bring Liverpool-inspired style to match day and beyond. Choose the home or away look that backs your team.',
    'A football-inspired jersey for supporters who want to wear their colours. Select Home or Away and check the photos before ordering. Contact us for sizing and product details.'],
  ['product-1797376093626-6a3f1', 'Casio Watches', 'Premium streetwear graphic tee. Bold design meets comfort.', fashionDetails('Mea Culpa Tee'),
    'Keep your look on time with a Casio watch. Pick the colour that fits your everyday style.',
    'A practical finishing touch for everyday outfits. Explore the available colour options and photos; contact us to confirm the model, features and specifications before ordering.'],
  ['product-1797099099007-893b8', 'Colourmatic Glasses', '', '',
    'Finish your look with Colourmatic glasses, an easy accessory for everyday style.',
    'Choose from the available frame colours and explore the photos to find your favourite. Contact us for lens, frame and fit details before ordering.'],
  ['product-1797098728668-245e7', 'Manchester United Authentic Jerseys', jerseyOld, jerseyDetails,
    'Show your Manchester United colours with a football-inspired jersey made for match-day style.',
    'Choose the Home or Away look and explore the product photos. Contact us for sizing and product details before ordering.'],
  ['product-1797098714337-0dae3', 'Manchester City Authentic Jerseys', jerseyOld, jerseyDetails,
    'Bring Manchester City-inspired style to your wardrobe, whether it is match day or an everyday outing.',
    'Pick your favourite Home or Away look and browse the photos. Contact us for sizing and product details before ordering.'],
  ['mea-culpa', 'Mea Culpa Tee', 'Premium streetwear graphic tee. Bold design meets comfort.', fashionDetails('Mea Culpa Tee'),
    'Make a statement in the Mea Culpa tee, an easy way to bring bold streetwear energy to your outfit.',
    'Pair it with your favourite jeans or layer it your way. Browse the available colours and photos, and contact us for size and fabric details.'],
  ['perfumes', 'Arthur Ford Perfumes', 'Designer-inspired fragrances for every occasion. Long-lasting scent.', genericDetails('Luxury Perfumes', 'Beauty'),
    'Find a finishing touch for your day with the Arthur Ford perfume collection.',
    'Choose from the listed Classic, Oud and Floral options. Contact us to confirm the fragrance, bottle size and other details before ordering.'],
  ['durags', 'Silk Durags', 'Premium silky durags for waves and style. Comfortable all-day wear.', accessoryDetails('Silk Durags'),
    'Complete your look with a silky durag, whether you are styling your waves or adding a pop of colour.',
    'Choose from a wide range of shades to suit your style. Browse the colour options and contact us for material and sizing details.'],
  ['bonnets', 'Satin Bonnets', 'Protect your hair in style. Satin-lined for maximum moisture retention.', accessoryDetails('Satin Bonnets'),
    'Wrap up your hair routine in style with a satin bonnet in a shade you love.',
    'A handy addition to your nighttime or at-home hair routine. Explore the colours and contact us for fit and material details.'],
  ['airpod-case-1', 'Silicon AirPod Case', 'Protective silicone case for AirPods. Sleek and durable.', genericDetails('AirPod Case Type 1', 'Electronics'),
    'Give your AirPods case a fresh look with a colourful silicone cover for everyday carry.',
    'Pick your favourite shade from the available options. Please confirm your AirPods model and case compatibility with us before ordering.'],
  ['phone-stand', 'Phone Stand', 'Adjustable phone stand for desk and bedside. Universal fit.', genericDetails('Phone Stand', 'Electronics'),
    'Keep your phone in view with a handy stand for your desk, bedside or everyday setup.',
    'Choose from the available colours and check the product photos. Contact us to confirm dimensions, adjustment and device compatibility.'],
  ['phone-stand-2', 'Phone Stand Pro', 'Premium aluminium phone stand with anti-slip base.', '',
    'Give your setup a tidy finishing touch with the Phone Stand Pro, made for keeping your phone in view.',
    'Choose Silver or Black to suit your space. Contact us to confirm the stand dimensions, materials and compatibility with your device.'],
  ['earmuffs', 'Winter Earmuffs', 'Plush winter earmuffs. Foldable design for easy carry.', '',
    'Add a cosy touch to cooler days with Winter Earmuffs in a colour that suits your look.',
    'Choose from the listed colours and bring a little extra style to your cold-weather outfits. Contact us for fit and material details.'],
  ['dr-martens', 'Dr Martens', 'Iconic leather boots. Classic 1460 style, built to last.', genericDetails('Dr Martens Boots', 'Footwear'),
    'Step out in a statement look with these Dr Martens boots, ready to anchor your everyday outfit.',
    'Select from the available sizes. Contact us for the exact model, materials, fit and product details before ordering.'],
  ['daras', 'Daras', 'Trendy streetwear sneakers. Cushioned sole for all-day comfort.', genericDetails('Dara Sneakers', 'Footwear'),
    'Refresh your rotation with Daras sneakers, an easy match for casual streetwear looks.',
    'Explore the available colours and contact us to confirm sizing, materials and product details before ordering.'],
  ['jersey', 'Arsenal Authentic Jerseys', jerseyOld, jerseyDetails,
    'Wear your Arsenal colours with a football-inspired jersey for match days and everyday outfits.',
    'Choose Home or Away and browse the product photos. Contact us for sizing and product details before ordering.'],
];

const phoneOldDetails = name => `${name} is listed in 99% condition. Contact us for the available specifications and further details before ordering.`;
export const phoneUpdates = [
  ['ip7-99', 'Google Pixel 7', '', phoneOldDetails('Google Pixel 7'),
    'Meet the Google Pixel 7, listed in 99% condition and ready to be part of your everyday routine.',
    'A smart choice if you are looking for a Pixel in the listed condition. Contact us to confirm storage, battery health, accessories and warranty before ordering.'],
  ['ip7p-99', 'Google Pixel 7 Pro', '', phoneOldDetails('Google Pixel 7 Pro'),
    'Discover the Google Pixel 7 Pro, listed in 99% condition for your next everyday upgrade.',
    'Explore the Pixel 7 Pro in the listed condition. Contact us to confirm storage, battery health, accessories and warranty before ordering.'],
];

export function updateCopy(items, updates) {
  if (!Array.isArray(items)) throw new Error('Catalogue is missing or invalid');
  const byId = new Map(items.map((item, index) => [item.id, index]));
  const result = items.map(item => ({ ...item }));
  for (const [id, name, oldDescription, oldDetails, description, details] of updates) {
    const index = byId.get(id);
    const item = index === undefined ? null : result[index];
    if (!item || item.name !== name || (item.description || '') !== oldDescription || (item.details || '') !== oldDetails) {
      throw new Error(`Product copy changed or product missing: ${id}. No product data was updated.`);
    }
    result[index] = { ...item, description, details };
  }
  return result;
}
