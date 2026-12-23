export type ProductCategory =
  | 'Cartões de Visita'
  | 'Panfletos e Folders'
  | 'Adesivos e Rótulos'
  | 'Banners e Lonas'
  | 'Papelaria Corporativa'
  | 'Brindes e Embalagens';

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  'Cartões de Visita',
  'Panfletos e Folders',
  'Adesivos e Rótulos',
  'Banners e Lonas',
  'Papelaria Corporativa',
  'Brindes e Embalagens',
];

export type OrderStatus =
  | 'aguardando_pagamento'
  | 'arte_em_conferencia'
  | 'em_producao'
  | 'pronto_retirada'
  | 'em_entrega'
  | 'entregue'
  | 'cancelado';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  aguardando_pagamento: 'Aguardando Pagamento',
  arte_em_conferencia: 'Arte em Conferência',
  em_producao: 'Em Produção',
  pronto_retirada: 'Pronto para Retirada',
  em_entrega: 'Saiu para Entrega',
  entregue: 'Entregue',
  cancelado: 'Cancelado',
};

export interface PriceTier {
  id?: string;
  quantity: number;
  costPrice: number; // Preço de custo FuturaIM
  colors?: string; // Ex: "4x0 (Só Frente)", "4x4 (Frente e Verso)"
  finishing?: string; // Ex: "Verniz UV Total Frente", "Laminação Fosca"
  paper?: string; // Ex: "Couché 300g", "Couché 250g"
  size?: string; // Ex: "88x48mm", "90x50mm"
  productionDays?: string; // Ex: "2 dias úteis"
  label?: string; // Rótulo extra opcional (ex: "Canto arredondado")
  sku?: string; // SKU específico da variação (opcional)
}

export interface ProductSpecs {
  paper: string;
  colors: string;
  finishing: string;
  size: string;
  productionDays: string;
}

export interface Product {
  id: string;
  sku: string; // Código FuturaIM para batimento CSV
  name: string;
  category: ProductCategory;
  shortDescription: string;
  description: string;
  imageUrl: string;
  specs: ProductSpecs;
  tiers: PriceTier[];
  customMarginPercent: number | null; // null usa margem da categoria/global
  featured: boolean;
  active: boolean;
  supplierUrl?: string;
  updatedAt: string;
}

export type RoundingMode = 'exact' | 'end_90' | 'end_00' | 'nearest_5';

export interface MarginSettings {
  globalMarginPercent: number; // Markup sobre o custo (%)
  fixedFeePerItem: number; // Taxa fixa por item (R$)
  roundingMode: RoundingMode;
  categoryMargins: Record<ProductCategory, number | null>;
}

export interface PaymentMethod {
  id: string;
  name: string;
  enabled: boolean;
  instructions: string;
}

export interface BusinessHours {
  weekdays: string;
  saturday: string;
  sunday: string;
}

export type TrustBadgeIcon =
  | 'store'
  | 'clock'
  | 'card'
  | 'whatsapp'
  | 'truck'
  | 'shield'
  | 'award'
  | 'sparkles';

export interface TrustBadge {
  icon: TrustBadgeIcon;
  title: string;
  subtitle: string;
}

export interface StoreSettings {
  storeName: string;
  tagline: string;
  phone: string;
  whatsapp: string;
  email: string;
  cnpj: string;
  pickupAddress: {
    street: string;
    number: string;
    complement: string;
    neighborhood: string;
    city: string;
    state: string;
    zipCode: string;
    reference: string;
  };
  hours: BusinessHours;
  deliveryFee: number;
  freeDeliveryAbove: number;
  paymentMethods: PaymentMethod[];
  announcementText: string;
  announcementEnabled: boolean;
  // Branding, icons, colors, SEO & tags (all optional for backwards compatibility)
  logoUrl?: string;
  faviconUrl?: string;
  heroImageUrl?: string;
  heroBadge?: string;
  heroTitle?: string;
  ctaPrimaryLabel?: string;
  ctaSecondaryLabel?: string;
  primaryColor?: string;
  accentColor?: string;
  headerColor?: string;
  seoTitle?: string;
  seoDescription?: string;
  metaKeywords?: string;
  storeTags?: string[];
  instagramUrl?: string;
  facebookUrl?: string;
  websiteUrl?: string;
  footerText?: string;
  trustBadges?: TrustBadge[];
  categoryIcons?: Partial<Record<ProductCategory, string>>;
  // Maintenance mode
  maintenanceMode?: boolean;
  maintenanceTitle?: string;
  maintenanceMessage?: string;
  maintenanceEta?: string;
}

export interface OrderItem {
  productId: string;
  sku: string;
  name: string;
  quantity: number;
  costPrice: number;
  unitTotalPrice: number; // Preço total da tiragem vendida ao cliente
  artworkNote: string;
  variationLabel?: string;
}

export type DeliveryMethod = 'retirada' | 'entrega';

export interface StatusHistoryEntry {
  status: OrderStatus;
  at: string;
  note: string;
  whatsappNotified: boolean;
}

export interface Order {
  id: string;
  code: string; // Ex: IM-1042
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  deliveryMethod: DeliveryMethod;
  deliveryAddress?: string;
  paymentMethod: string;
  items: OrderItem[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  totalCost: number;
  estimatedProfit: number;
  status: OrderStatus;
  source: 'site' | 'whatsapp' | 'manual';
  notes: string;
  createdAt: string;
  updatedAt: string;
  history: StatusHistoryEntry[];
}

export interface CartItem {
  key: string;
  productId: string;
  tierId?: string;
  sku: string;
  name: string;
  category: ProductCategory;
  imageUrl: string;
  quantity: number;
  costPrice: number;
  salePrice: number;
  artworkNote: string;
  finishing: string;
  colors?: string;
  paper?: string;
  size?: string;
  label?: string;
  variationLabel?: string;
}

export interface CsvImportRecord {
  id: string;
  filename: string;
  importedAt: string;
  totalRows: number;
  updatedProducts: number;
  createdProducts: number;
}

export interface WhatsAppMessage {
  id: string;
  sender: 'customer' | 'assistant' | 'agent';
  text: string;
  at: string;
  createdOrderCode?: string;
}

export interface WhatsAppConversation {
  id: string;
  customerName: string;
  phone: string;
  channel: 'evolution' | 'simulator';
  lastMessageAt: string;
  messages: WhatsAppMessage[];
}

export interface WhatsAppDispatchLog {
  id: string;
  orderCode: string;
  phone: string;
  status: OrderStatus;
  message: string;
  sentAt: string;
  delivered: boolean;
  providerResponse: string;
}

export interface WhatsAppConfig {
  assistantName: string;
  greetingMessage: string;
  toneInstructions: string;
  autoCreateOrders: boolean;
  autoNotifyOnStatusChange: boolean;
  statusTemplates: Record<OrderStatus, string>;
}

export interface AppData {
  products: Product[];
  margins: MarginSettings;
  orders: Order[];
  settings: StoreSettings;
  whatsappConfig: WhatsAppConfig;
  conversations: WhatsAppConversation[];
  dispatchLogs: WhatsAppDispatchLog[];
  csvImports: CsvImportRecord[];
}

export interface EvolutionStatusInfo {
  configured: boolean;
  hasUrl: boolean;
  hasApiKey: boolean;
  hasInstanceName: boolean;
  hasWebhookSecret: boolean;
  instanceNameMasked: string;
  webhookPath: string;
}

export interface AdminStatus {
  mode: 'env' | 'claimed' | 'unclaimed';
  authenticated: boolean;
}
