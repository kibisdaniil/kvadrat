// Справочник населённых пунктов Беларуси (центры — для карты и демо-данных).
export const REGIONS = ['Минск', 'Брестская область', 'Витебская область', 'Гомельская область', 'Гродненская область', 'Минская область', 'Могилёвская область'];

export const CITIES = [
  { name: 'Минск', region: 'Минск', lat: 53.9006, lng: 27.559, pop: 10, districts: ['Центральный', 'Советский', 'Первомайский', 'Партизанский', 'Заводской', 'Ленинский', 'Октябрьский', 'Московский', 'Фрунзенский'] },
  { name: 'Брест', region: 'Брестская область', lat: 52.0976, lng: 23.7341, pop: 5, districts: ['Ленинский', 'Московский'] },
  { name: 'Витебск', region: 'Витебская область', lat: 55.1904, lng: 30.2049, pop: 5, districts: ['Железнодорожный', 'Первомайский', 'Октябрьский'] },
  { name: 'Гомель', region: 'Гомельская область', lat: 52.4345, lng: 30.9754, pop: 6, districts: ['Железнодорожный', 'Новобелицкий', 'Советский', 'Центральный'] },
  { name: 'Гродно', region: 'Гродненская область', lat: 53.6694, lng: 23.8131, pop: 5, districts: ['Ленинский', 'Октябрьский'] },
  { name: 'Могилёв', region: 'Могилёвская область', lat: 53.9007, lng: 30.3313, pop: 5, districts: ['Ленинский', 'Октябрьский', 'Первомайский'] },
  { name: 'Барановичи', region: 'Брестская область', lat: 53.1327, lng: 26.0139, pop: 2, districts: [] },
  { name: 'Бобруйск', region: 'Могилёвская область', lat: 53.1384, lng: 29.2214, pop: 2, districts: [] },
  { name: 'Борисов', region: 'Минская область', lat: 54.2279, lng: 28.505, pop: 2, districts: [] },
  { name: 'Пинск', region: 'Брестская область', lat: 52.1229, lng: 26.0951, pop: 2, districts: [] },
  { name: 'Орша', region: 'Витебская область', lat: 54.5081, lng: 30.4172, pop: 1, districts: [] },
  { name: 'Мозырь', region: 'Гомельская область', lat: 52.0495, lng: 29.2456, pop: 1, districts: [] },
  { name: 'Солигорск', region: 'Минская область', lat: 52.7875, lng: 27.5415, pop: 1, districts: [] },
  { name: 'Лида', region: 'Гродненская область', lat: 53.8884, lng: 25.2995, pop: 1, districts: [] },
  { name: 'Молодечно', region: 'Минская область', lat: 54.3103, lng: 26.8453, pop: 1, districts: [] },
  { name: 'Новополоцк', region: 'Витебская область', lat: 55.5316, lng: 28.6586, pop: 1, districts: [] },
  { name: 'Полоцк', region: 'Витебская область', lat: 55.4879, lng: 28.7856, pop: 1, districts: [] },
  { name: 'Жодино', region: 'Минская область', lat: 54.0987, lng: 28.3322, pop: 1, districts: [] },
  { name: 'Слуцк', region: 'Минская область', lat: 53.0273, lng: 27.5599, pop: 1, districts: [] },
  { name: 'Боровляны', region: 'Минская область', lat: 54.0, lng: 27.7, pop: 1, districts: [] },
  { name: 'Ждановичи', region: 'Минская область', lat: 53.9667, lng: 27.4333, pop: 1, districts: [] },
  { name: 'Дзержинск', region: 'Минская область', lat: 53.6833, lng: 27.1333, pop: 1, districts: [] },
];

export const CITY_BY_NAME = Object.fromEntries(CITIES.map((c) => [c.name, c]));

export const ENUMS = {
  deal_type: { sale: 'Продажа', rent: 'Аренда на длительный срок', daily: 'Посуточная аренда' },
  property_type: { flat: 'Квартира', room: 'Комната', house: 'Дом', garage: 'Гараж', commercial: 'Офис' },
  market: { secondary: 'Вторичное жильё', new: 'Новостройка' },
  wall_material: { panel: 'Панель', brick: 'Кирпич', monolith: 'Монолит', block: 'Блок', wood: 'Дерево', other: 'Другое' },
  repair: { none: 'Без ремонта', cosmetic: 'Косметический', euro: 'Евроремонт', design: 'Дизайнерский' },
  bathroom: { separate: 'Раздельный', combined: 'Совмещённый', multiple: 'Два и более' },
  account_type: { individual: 'Частное лицо', agent: 'Агент / риелтор', company: 'Агентство / застройщик' },
  complaint_reason: { fraud: 'Мошенничество', wrong_info: 'Неверная информация', foreign_photos: 'Чужие фото', outdated: 'Неактуально', spam: 'Спам', abuse: 'Оскорбления' },
};
