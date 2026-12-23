import { Wrench, Clock, MessageCircle, Phone, Mail } from 'lucide-react';
import type { StoreSettings } from '../types';

interface MaintenancePageProps {
  settings: StoreSettings;
  onOpenWhatsApp: (initialPrompt?: string) => void;
}

export function MaintenancePage({ settings, onOpenWhatsApp }: MaintenancePageProps) {
  const headerColor = settings.headerColor || '#0B2D5B';
  const primaryColor = settings.primaryColor || '#1351B4';
  const accentColor = settings.accentColor || '#FF5A1F';

  const title = settings.maintenanceTitle?.trim() || 'Estamos em manutenção';
  const message =
    settings.maintenanceMessage?.trim() ||
    'Estamos atualizando nosso catálogo e sistema para atender você ainda melhor. Voltamos em breve!';
  const eta = settings.maintenanceEta?.trim();

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-center">
          {settings.logoUrl ? (
            <img
              src={settings.logoUrl}
              alt={settings.storeName}
              className="h-9 max-w-[200px] object-contain"
            />
          ) : (
            <span className="text-xl font-extrabold font-display" style={{ color: headerColor }}>
              {settings.storeName}
            </span>
          )}
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-16">
        <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-sm p-8 sm:p-10 text-center space-y-6">
          <div
            className="w-16 h-16 rounded-2xl mx-auto flex items-center justify-center"
            style={{ backgroundColor: `${accentColor}14` }}
          >
            <Wrench className="w-8 h-8" style={{ color: accentColor }} />
          </div>

          <div className="space-y-3">
            <h1
              className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight"
              style={{ color: headerColor }}
            >
              {title}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-md mx-auto">
              {message}
            </p>
          </div>

          {eta && (
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#F6F8FB] border border-slate-200 text-xs font-semibold text-slate-700">
              <Clock className="w-4 h-4 shrink-0" style={{ color: primaryColor }} />
              <span>{eta}</span>
            </div>
          )}

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() =>
                onOpenWhatsApp('Olá! Vi que o site está em manutenção. Gostaria de fazer um orçamento.')
              }
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              Falar no WhatsApp
            </button>
          </div>

          {(settings.phone || settings.email) && (
            <div className="pt-5 border-t border-slate-100 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-500">
              {settings.phone && (
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Phone className="w-3.5 h-3.5" style={{ color: primaryColor }} />
                  {settings.phone}
                </span>
              )}
              {settings.email && (
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5" style={{ color: primaryColor }} />
                  {settings.email}
                </span>
              )}
            </div>
          )}
        </div>
      </main>

      <footer className="py-6 text-center text-xs text-slate-500">
        {settings.storeName}
        {settings.cnpj ? ` · CNPJ ${settings.cnpj}` : ''}
      </footer>
    </div>
  );
}
