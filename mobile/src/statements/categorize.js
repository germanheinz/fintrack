// Suggests one of the default category names from a bank statement description.
// Matching is best-effort; anything unknown falls back to "Other" / "Other Income".
const EXPENSE_RULES = [
  ['Groceries', /mercadona|carrefour|lidl|\bdia\b|aldi|eroski|alcampo|supermerc|consum|hipercor|ahorramas|bonpreu|caprabo/],
  ['Restaurants', /restaur|cafeter|\bbar\b|burger|mcdonald|telepizza|pizz|glovo|uber ?eats|just ?eat|starbucks|kebab|sushi|taberna/],
  ['Fuel', /repsol|cepsa|\bbp\b|shell|galp|gasolin|petrol|carburant|estacion de servicio/],
  ['Transport', /uber|cabify|bolt|renfe|metro|emt\b|taxi|bicing|blablacar|ryanair|vueling|parking|peaje|\bttp\b|alsa/],
  ['Utilities', /iberdrola|endesa|naturgy|holaluz|vodafone|movistar|orange|telefonica|digi|yoigo|masmovil|pepephone|agua|canal de isabel|gas natural|electric/],
  ['Subscriptions', /netflix|spotify|hbo|disney|prime video|amazon prime|apple\.com|icloud|google (one|play)|youtube|dazn|openai|chatgpt|patreon/],
  ['Pharmacy', /farmaci/],
  ['Health', /clinica|hospital|dentist|medic|sanitas|adeslas|asisa|fisio|optic/],
  ['Rent / Mortgage', /alquiler|hipoteca|arrendamiento|comunidad de propietarios/],
  ['Clothing', /zara|h&m|primark|mango|decathlon|pull ?& ?bear|bershka|stradivarius|uniqlo/],
  ['Entertainment', /cine|teatro|ticketmaster|steam|playstation|nintendo|xbox|entradas/],
  ['Travel', /booking|airbnb|hotel|iberia|trainline|expedia|hostal/],
  ['Education', /universidad|academia|udemy|coursera|colegio|matricula|libreria/],
];

const INCOME_RULES = [
  ['Salary', /nomina|salario|payroll|sueldo/],
  ['Freelance', /factura|honorarios/],
  ['Investments', /dividendo|intereses|inversion|broker/],
];

const strip = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function suggestCategoryName(description, type) {
  const text = strip(description || '');
  const rules = type === 'INCOME' ? INCOME_RULES : EXPENSE_RULES;
  const hit = rules.find(([, pattern]) => pattern.test(text));
  if (hit) return hit[0];
  return type === 'INCOME' ? 'Other Income' : 'Other';
}

// categories: the user's categories ({ id, name, type }). Never returns null while
// the user has at least one category of that type.
export function resolveCategoryId(categories, description, type) {
  const ofType = categories.filter((c) => c.type === type);
  const wanted = suggestCategoryName(description, type);
  const match = ofType.find((c) => c.name === wanted) || ofType.find((c) => c.name.startsWith('Other'));
  return (match || ofType[0] || null)?.id ?? null;
}
