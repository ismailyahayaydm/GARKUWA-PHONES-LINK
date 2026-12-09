export type PhoneBrand =
  | 'Samsung'
  | 'Infinix'
  | 'Redmi'
  | 'Xiaomi'
  | 'Tecno'
  | 'Pixel'
  | 'Other';

export type PhoneCategory =
  | 'Flagship'
  | 'Foldable'
  | 'Mid-Range'
  | 'Everyday Value';

export type Model3DPreset =
  | 'flagship-bar'
  | 'pixel-visor'
  | 'foldable'
  | 'triple-cam';

export interface PhoneItem {
  id: string;
  name: string;
  brand: PhoneBrand;
  category: PhoneCategory;
  condition: 'Brand New Sealed';
  storage: string;
  ram: string;
  battery: string;
  colors: string[];
  description: string;
  imageUrl: string;
  mediaId: string;
  priceLabel: string;
  discountTag: string;
  inStock: boolean;
  featured: boolean;
  model3dPreset: Model3DPreset;
  accentHex: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PromotionItem {
  id: string;
  title: string;
  message: string;
  discountText: string;
  brand: string;
  code: string;
  active: boolean;
  expiresAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreSettings {
  storeName: string;
  whatsappNumber: string;
  address: string;
  email: string;
  announcement: string;
  showPrices: boolean;
  updatedAt?: unknown;
}

export interface CustomerInquiry {
  id: string;
  customerName: string;
  customerAddress: string;
  phoneWanted: string;
  question: string;
  attachmentUrl?: string;
  status: 'New' | 'Replied' | 'Completed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BagItem {
  phone: PhoneItem;
  selectedColor: string;
  quantity: number;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface MarketPhoneSummary {
  name: string;
  brand: PhoneBrand;
  category: PhoneCategory;
  releaseYear: string;
  storage: string;
  ram: string;
  battery: string;
  highlight: string;
  accentHex: string;
  model3dPreset: Model3DPreset;
}

export interface MarketPhoneGenerated extends MarketPhoneSummary {
  display: string;
  chipset: string;
  camera: string;
  colors: string[];
  description: string;
  highlights: string[];
  imageUrl: string;
  candidateCount?: number;
  sources: GroundingSource[];
}
