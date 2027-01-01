import { ShieldCheck } from 'lucide-react';

export function Footer() {
  return (
    <footer className="mt-16 border-t border-[#E6E8EC]/10 bg-[#07080A]">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex items-start gap-3">
          <ShieldCheck
            className="mt-0.5 h-4 w-4 shrink-0 text-[#D4AF37]"
            aria-hidden="true"
          />
          <p className="text-xs leading-relaxed text-[#9BA2B0]">
            <strong className="font-semibold text-[#E6E8EC]">Aviso importante:</strong>{' '}
            Preços, condições de frete, estoque, vendedor e disponibilidade podem mudar a qualquer
            momento e devem ser conferidos diretamente no anúncio original antes de fechar compra.
            O Radar PVSR exibe apenas informações públicas encontradas na busca e redireciona para o
            anúncio original — nunca pedimos senha de marketplace e nunca realizamos compras
            automáticas.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E8EC]/6 pt-4 text-[11px] text-[#6C7382]">
          <span>Radar PVSR — Campeões de Vendas</span>
          <span>Consulta independente de anúncios públicos</span>
        </div>
      </div>
    </footer>
  );
}
