# Radar PVSR — Campeões de Vendas — publicar

App AI Studio: c251160b-cbc4-4171-a5e4-3f64c11f1191
Build local conferido em 01/01/2027: vite build OK (dist/index.html 1,53 kB, JS 263,26 kB, CSS 24,57 kB). Ajuste mínimo: esbuild ^0.25.0 -> ^0.28.0 (conflito de peer com vite 8).
Adaptador Vercel adicionado sem alterar estética/código do app: api/bestsellers.ts, api/cheapest.ts, api/health.ts (reusam src/server/radarService.ts) + vercel.json (build npm run build, output dist, rewrite SPA fora de /api/).
.env.example removido do pacote; nenhuma chave incluída.

## Rota pela interface web (conectores deram 403)
1. GitHub web (conta peokcnfhuj): criar repo público `radar-pvsr-campeoes-vendas` e subir TODOS os arquivos desta pasta (sem node_modules/dist).
2. Vercel web: Add New Project importando esse repo, framework Vite, build `npm run build`, output `dist`.
3. Settings > Deployment Protection: desligar "Require Log In" (link público sem login).
4. Settings > Environment Variables: criar `GEMINI_API_KEY` (Production/Preview/Development) com a chave gratuita já existente do Radar de lugares — valor nunca no chat/código. Sem ela, /api/bestsellers e /api/cheapest retornam 503 honesto; a interface abre normalmente.
5. Deploy e conferir: home pública, abas "O que mais vende" e "Achar o mais barato", /api/health ok. Busca ao vivo pode bater 429 (limite) — erro honesto na tela, sem dado inventado.
