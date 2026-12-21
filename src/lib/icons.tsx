import {
  Store,
  Clock,
  CreditCard,
  MessageCircle,
  Truck,
  ShieldCheck,
  Award,
  Sparkles,
  FileText,
  Layers,
  Tag,
  Image as ImageIcon,
  Briefcase,
  Gift,
  Package,
  Sticker,
  Flag,
  BookOpen,
  type LucideIcon,
} from 'lucide-react';
import type { TrustBadgeIcon } from '../types';

export const TRUST_ICON_OPTIONS: Array<{ value: TrustBadgeIcon; label: string; Icon: LucideIcon }> = [
  { value: 'store', label: 'Loja / Retirada', Icon: Store },
  { value: 'clock', label: 'Relógio / Prazo', Icon: Clock },
  { value: 'card', label: 'Cartão / Pagamento', Icon: CreditCard },
  { value: 'whatsapp', label: 'WhatsApp / Suporte', Icon: MessageCircle },
  { value: 'truck', label: 'Entrega / Frete', Icon: Truck },
  { value: 'shield', label: 'Segurança / Garantia', Icon: ShieldCheck },
  { value: 'award', label: 'Qualidade / Prêmio', Icon: Award },
  { value: 'sparkles', label: 'Destaque / Novo', Icon: Sparkles },
];

export function getTrustIcon(icon?: TrustBadgeIcon): LucideIcon {
  return TRUST_ICON_OPTIONS.find((opt) => opt.value === icon)?.Icon || Store;
}

export const CATEGORY_ICON_OPTIONS: Array<{ value: string; label: string; Icon: LucideIcon }> = [
  { value: '', label: 'Sem ícone', Icon: Package },
  { value: 'card', label: 'Cartão', Icon: CreditCard },
  { value: 'file', label: 'Folheto', Icon: FileText },
  { value: 'layers', label: 'Camadas / Folder', Icon: Layers },
  { value: 'sticker', label: 'Adesivo', Icon: Sticker },
  { value: 'tag', label: 'Rótulo / Tag', Icon: Tag },
  { value: 'flag', label: 'Banner / Lona', Icon: Flag },
  { value: 'image', label: 'Impressão / Arte', Icon: ImageIcon },
  { value: 'briefcase', label: 'Papelaria', Icon: Briefcase },
  { value: 'book', label: 'Catálogo', Icon: BookOpen },
  { value: 'gift', label: 'Brinde / Embalagem', Icon: Gift },
  { value: 'package', label: 'Pacote / Caixa', Icon: Package },
];

export function getCategoryIcon(key?: string): LucideIcon | null {
  if (!key) return null;
  return CATEGORY_ICON_OPTIONS.find((opt) => opt.value === key)?.Icon || null;
}
