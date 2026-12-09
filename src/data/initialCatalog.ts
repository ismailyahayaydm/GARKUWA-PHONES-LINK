import seedData from './seedCatalog.json';
import { PhoneItem, PromotionItem, StoreSettings } from '../types';

export const DEFAULT_STORE_SETTINGS: StoreSettings = seedData.settings as StoreSettings;

export const STORE_COVER_SLIDES = [
  {
    id: 'hero-cover',
    title: 'Royal Flagship Collection',
    subtitle: 'Factory-sealed Samsung, Google Pixel, Xiaomi, Redmi, Infinix & Tecno.',
    imageUrl: '/src/assets/images/hero_garkuwa_blue_gold_cover_1796829939376.jpg',
  },
  {
    id: 'showcase-cover',
    title: 'Precision Engineered Hardware',
    subtitle: 'Inspect every curve in our interactive 3D showcase before visiting Kano.',
    imageUrl: '/src/assets/images/banner_flagship_showcase_cover_1796829939548.jpg',
  },
  {
    id: 'boutique-cover',
    title: 'Farm Center Kano · Shop 13 Lukoro B Plaza',
    subtitle: 'Trusted retail showroom with instant live price verification on WhatsApp.',
    imageUrl: '/src/assets/images/banner_kano_luxury_store_cover_1796829940002.jpg',
  },
];

export const STORE_SIGN_PHOTO = '/assets/aistudio/IMG-20261209-WA0018_137e108b.jpg';

export const BUILTIN_GALLERY_PHOTOS: { label: string; url: string }[] = [
  { label: 'Infinix Hot 70 (Lavender Boxed)', url: '/assets/aistudio/IMG-20261209-WA0029_2__d7c96b2c.jpg' },
  { label: 'Samsung Galaxy A07 Trio', url: '/assets/aistudio/IMG-20261209-WA0020_1__1c5e96e1.jpg' },
  { label: 'Redmi A7 (Red Box + Device)', url: '/assets/aistudio/IMG-20261209-WA0067_1__e85ceb1b.jpg' },
  { label: 'Redmi A7 (Midnight Black)', url: '/assets/aistudio/IMG-20261209-WA0066_1__0cfd9503.jpg' },
  { label: 'Tecno Pop 20C (Boxed)', url: '/assets/aistudio/IMG-20261209-WA0019_1__8846ccc1.jpg' },
  { label: 'Google Pixel 9 Pro XL (256GB)', url: '/assets/aistudio/IMG-20261209-WA0055_1__b0a28a8b.jpg' },
  { label: 'Samsung Galaxy A17 (Royal Blue)', url: '/assets/aistudio/IMG-20261209-WA0045_1__d1596d0d.jpg' },
  { label: 'Samsung Galaxy A17 (Obsidian Black)', url: '/assets/aistudio/IMG-20261209-WA0035_1__05b7242b.jpg' },
  { label: 'Samsung Galaxy A17 (Rose Pink)', url: '/assets/aistudio/IMG-20261209-WA0046_1__210a2aaf.jpg' },
  { label: 'Samsung Galaxy A16 (Pearl White)', url: '/assets/aistudio/IMG-20261209-WA0044_1__2d581e4d.jpg' },
  { label: 'Samsung Galaxy S10 Series', url: '/assets/aistudio/IMG-20261209-WA0054_1__6ba26427.jpg' },
  { label: 'Samsung Galaxy Z Fold Series', url: '/assets/aistudio/IMG-20261209-WA0056_1__aa1e5467.jpg' },
  { label: 'Google Pixel 8 (128GB)', url: '/assets/aistudio/IMG-20261209-WA0016_e26c5905.jpg' },
  { label: 'Google Pixel Fold (Porcelain)', url: '/assets/aistudio/IMG-20261209-WA0006_f39d9e1c.jpg' },
  { label: 'Google Pixel Fold Stack', url: '/assets/aistudio/IMG-20261209-WA0005_452f5903.jpg' },
  { label: 'M-Horse M16 Pro Max (Boxed)', url: '/assets/aistudio/IMG-20261209-WA0031_1__006c9e49.jpg' },
  { label: 'Samsung Galaxy S9 Series', url: '/assets/aistudio/IMG-20261209-WA0057_1__27ec6d61.jpg' },
];

export const INITIAL_PROMOTIONS: PromotionItem[] = seedData.promotions as PromotionItem[];
export const INITIAL_PHONES: PhoneItem[] = seedData.phones as PhoneItem[];
