import { useState } from 'react';
import { Lock, ArrowLeft, Loader2 } from 'lucide-react';
import type { AdminStatus } from '../types';

interface AdminAuthGateProps {
  status: AdminStatus;
  storeName: string;
  onAuthenticated: (token: string, mode: 'env' | 'claimed') => void;
  onBackToStore: () => void;
}

export function AdminAuthGate({
  status,
  storeName,
  onAuthenticated,
  onBackToStore,
}: AdminAuthGateProps) {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isClaim = status.mode === 'unclaimed';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (isClaim && passcode !== confirmPasscode) {
      setError('As senhas não conferem.');
      return;
    }
    if (passcode.trim().length < 4) {
      setError('Use pelo menos 4 caracteres.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = isClaim ? '/api/admin/claim' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcode.trim() }),
      });
      const json = (await res.json()) as { token?: string; mode?: 'env' | 'claimed'; error?: string };
      if (!res.ok || !json.token) {
        setError(json.error || 'Não foi possível validar o acesso.');
        return;
      }
      onAuthenticated(json.token, json.mode || 'claimed');
    } catch {
      setError('Erro ao conectar ao servidor.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-sm p-8">
        <button
          type="button"
          onClick={onBackToStore}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#0B2D5B] mb-6"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Voltar para a vitrine
        </button>

        <div className="w-11 h-11 rounded-lg bg-[#0B2D5B]/8 flex items-center justify-center mb-4">
          <Lock className="w-5 h-5 text-[#0B2D5B]" />
        </div>

        <h1 className="text-xl font-bold text-[#0B2D5B] font-display">
          {isClaim ? 'Criar Senha do Gestor' : 'Acesso ao Painel Administrativo'}
        </h1>
        <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
          {isClaim
            ? `Primeiro acesso à gestão da ${storeName}. Defina uma senha para proteger sua tabela de custos FuturaIM, margens, pedidos e relatórios.`
            : 'Digite sua senha administrativa para gerenciar catálogo, CSV FuturaIM, pedidos e WhatsApp.'}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="admin-pass" className="block text-xs font-medium text-slate-700 mb-1.5">
              {isClaim ? 'Nova senha administrativa' : 'Senha administrativa'}
            </label>
            <input
              id="admin-pass"
              type="password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              autoComplete={isClaim ? 'new-password' : 'current-password'}
              placeholder="Mínimo 4 caracteres"
              className="w-full border border-slate-300 rounded-lg px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#1351B4] focus:ring-2 focus:ring-[#1351B4]/15"
              required
            />
          </div>

          {isClaim && (
            <div>
              <label htmlFor="admin-pass-confirm" className="block text-xs font-medium text-slate-700 mb-1.5">
                Confirmar senha
              </label>
              <input
                id="admin-pass-confirm"
                type="password"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                autoComplete="new-password"
                placeholder="Repita a senha"
                className="w-full border border-slate-300 rounded-lg px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#1351B4] focus:ring-2 focus:ring-[#1351B4]/15"
                required
              />
            </div>
          )}

          {error && (
            <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-[#1351B4] hover:bg-[#0F4296] text-white text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {isClaim ? 'Salvar senha e entrar' : 'Entrar no painel'}
          </button>
        </form>

        <p className="text-xs text-slate-500 mt-5 leading-relaxed">
          Você também pode definir a variável <code className="font-mono text-slate-700">ADMIN_PASSCODE</code> no painel Settings &gt; Secrets para sobrescrever esta senha.
        </p>
      </div>
    </div>
  );
}
