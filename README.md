# capitalflow

Simulador financeiro com carteira de investimentos fictícia: compare CDB, LCI/LCA, Tesouro Selic e poupança com as taxas de hoje do Banco Central, projete aportes com juros compostos e monte uma carteira de ações da B3 com R$ 100 mil de mentira e cotações de verdade.

Projeto de portfólio de **Isaac Mangelli Silva**.

**Ver online:** https://capitalflow-mu.vercel.app (crie uma conta e use a carteira de treino)

> **Aviso:** o dinheiro é fictício e nada aqui é recomendação de investimento. É uma ferramenta de estudo.

![Painel com as taxas do Banco Central](docs/painel.png)

## Funcionalidades

- **Capi, a capivara guia:** na primeira visita a cada tela, um tour passo a passo explica o que é cada parte. Depois ela fica no canto da tela; um clique repete a explicação da página atual.
- **Contas:** cadastro, login, logout e "sair de todos os aparelhos", com sessão por cookie httpOnly.
- **Taxas reais do Banco Central** (API SGS): Selic meta, CDI, IPCA acumulado em 12 meses, IPCA mês a mês e rendimento da poupança. Ficam numa faixa no topo de todas as telas.
- **Simulador de juros compostos:** valor inicial, aporte mensal, prazo (até 50 anos) e taxa (CDI, Selic, poupança ou outra). Mostra quanto você guardou, quanto veio de juros e o valor em dinheiro de hoje, descontando a inflação.
- **Comparador de renda fixa:** CDB (% do CDI), LCI/LCA (% do CDI, isenta de IR), Tesouro Selic e poupança, com a tabela regressiva do imposto de renda pelo prazo, ganho real acima da inflação e o percentual do CDI a partir do qual o CDB passa a valer mais que a LCI.
- **Carteira de treino:** cada conta começa com R$ 100.000,00 fictícios. Compre e venda ações, FIIs e ETFs da B3 pelo preço da última cotação; veja patrimônio, preço médio, resultado por ativo, lucro realizado, alocação em gráfico de rosca e o histórico de ordens. Dá para zerar e recomeçar.
- **Página de cada ativo:** cotação, máxima e mínima do dia, variação em 3 meses, gráfico de fechamento e boleta de compra e venda.
- **Busca de ativos** por código ou nome.
- **Interface animada:** gráficos que se desenham, números que contam até o valor e a Capi reagindo ao que acontece. Quem ativa "reduzir movimento" no sistema recebe a versão sem animações.

| Login | Tour guiado |
| --- | --- |
| ![Tela de login](docs/login.png) | ![Tour com a Capi](docs/tour.png) |

| Juros compostos | Comparar renda fixa |
| --- | --- |
| ![Simulador de juros compostos](docs/juros-compostos.png) | ![Comparador de renda fixa](docs/renda-fixa.png) |

| Carteira | Ativo |
| --- | --- |
| ![Carteira de treino](docs/carteira.png) | ![Página de um ativo](docs/ativo.png) |

## De onde vêm os dados

| Dado | Fonte | Chave? |
| --- | --- | --- |
| Selic, CDI, IPCA, poupança | [API SGS do Banco Central](https://dadosabertos.bcb.gov.br/dataset/11-taxa-de-juros---selic) (séries 432, 4389, 13522, 433 e 195) | Não |
| Cotações, histórico e busca de ativos da B3 | [brapi.dev](https://brapi.dev) | Opcional |

**Sem chave da brapi**, o app funciona, mas só com os ativos de teste que a brapi libera de graça: **PETR4, VALE3, ITUB4 e MGLU3**. Os outros ativos aparecem na busca, e a página deles explica que falta a chave.

**Para liberar todos os ativos (grátis):**

1. Crie uma conta em https://brapi.dev/dashboard.
2. Copie o token que aparece no painel.
3. Coloque no `.env` (desenvolvimento) ou nas variáveis de ambiente da Vercel (produção): `BRAPI_API_KEY=seu_token`.

A chave fica só no servidor; o navegador nunca a vê. As cotações podem ter atraso de até 30 minutos (é assim no plano gratuito da brapi).

**Economia de cota:** cada cotação fica guardada no banco por 15 minutos (`QUOTE_TTL_MINUTES`), o histórico por 6 horas e as taxas do Banco Central por 6 horas. Se a fonte cair, o app mostra o último valor guardado e avisa que ele pode estar desatualizado. Há também um teto diário de chamadas à brapi somando todas as contas (`BRAPI_DAILY_LIMIT`, padrão 300).

## Stack

| Camada | Tecnologias |
| --- | --- |
| API | Node.js 24 (TypeScript nativo), Express 5, PostgreSQL (`pg`; PGlite no desenvolvimento), zod, helmet, express-rate-limit, pino |
| Web | React 19, Vite, TypeScript, gráficos e mascote próprios em SVG, animações em CSS |
| Testes | Vitest e Supertest, com o Banco Central e a brapi simulados (nenhum teste chama serviço externo) |
| Infra | Vercel (CDN + função serverless), Neon (Postgres), Docker, GitHub Actions, CodeQL, Dependabot |

## Arquitetura

```
apps/
  api/   API REST + Postgres. No Docker também serve o front-end compilado.
    src/market/     clientes do Banco Central e da brapi, cache no banco, cota diária
    src/sim/        contas de juros compostos, IR regressivo e comparação de renda fixa
    src/portfolio/  carteira: saldo, posições, ordens e resultado
    src/auth/       hash de senha (scrypt) e sessões
    src/middleware/ sessão, CSRF e rate limit guardado no banco
    src/routes/     auth, market, simulate, portfolio
    src/vercel.ts   entrada da função serverless na Vercel
  web/   SPA em React
scripts/build-vercel.mjs  monta o pacote da Vercel (.vercel/output)
```

**Dinheiro em centavos:** saldos e preços ficam em `BIGINT` (centavos), sem erro de arredondamento de ponto flutuante.

**Ordens:** o preço vem sempre do servidor (o navegador manda só o código e a quantidade). Cada ordem roda numa transação que trava a carteira (`SELECT … FOR UPDATE`), então duas ordens ao mesmo tempo não gastam o mesmo dinheiro. Se a cotação não puder ser atualizada, a ordem é recusada em vez de usar um preço velho.

**Preço médio e lucro:** na compra, o custo soma ao total pago; na venda, sai do custo a parte proporcional às ações vendidas, e a diferença para o valor da venda vira lucro (ou prejuízo) realizado. Não há corretagem nem imposto sobre ações.

**Banco de dados:** com `DATABASE_URL` o app usa esse Postgres (em produção, o Neon). Sem ela, usa o [PGlite](https://pglite.dev), o Postgres compilado para WebAssembly rodando dentro do Node: não precisa instalar nada para desenvolver, e os testes rodam contra Postgres de verdade.

## Como as contas são feitas

- **Taxa mensal:** `(1 + taxa anual)^(1/12) − 1`.
- **Juros compostos:** a cada mês, o saldo rende a taxa mensal e recebe o aporte. O "dinheiro de hoje" divide o saldo pela inflação acumulada no período (IPCA dos últimos 12 meses, mantido constante).
- **Imposto de renda (CDB e Tesouro):** tabela regressiva pelo prazo em dias: até 180 dias 22,5%; até 360, 20%; até 720, 17,5%; acima disso, 15%. Incide só sobre o lucro.
- **LCI/LCA e poupança:** isentas de IR para pessoa física.
- **Tesouro Selic:** aproximado pela Selic meta, sem a taxa de custódia da B3.
- **Poupança:** usa o rendimento do último mês publicado, repetido pelo prazo.
- **Ponto de virada CDB × LCI:** busca binária do percentual do CDI em que o CDB, depois do IR, rende o mesmo que a LCI.

São estimativas: as taxas futuras vão mudar, e cada título tem regras próprias (carência, liquidez, garantia do FGC).

## Como rodar

Requisito: Node.js 24 ou superior.

```bash
npm install
cp .env.example .env      # opcional; os padrões funcionam em desenvolvimento
npm run dev:api           # API em http://localhost:3333
npm run dev:web           # site em http://localhost:5173
```

No desenvolvimento os dados ficam em `apps/api/data/pg` (PGlite). A API precisa de internet para buscar as taxas e as cotações.

> No Windows, se o PowerShell bloquear o `npm` ("a execução de scripts foi desabilitada"), use `npm.cmd` no lugar de `npm`.

### Docker

```bash
docker compose up --build   # http://localhost:3333
```

Os dados ficam no volume `capitalflow-data` (PGlite) ou num Postgres externo, se você definir `DATABASE_URL`. Atrás de HTTPS, defina `COOKIE_SECURE=true`.

### Vercel + Neon (produção)

1. Crie o projeto na Vercel e conecte este repositório (cada push no `main` publica sozinho).
2. Na aba **Storage**, adicione um banco **Neon** e conecte ao projeto. A integração cria a variável `DATABASE_URL`; nenhuma senha vai para o código.
3. Opcional: em **Settings → Environment Variables**, adicione `BRAPI_API_KEY` para liberar todos os ativos.
4. O `vercel.json` já manda a Vercel rodar `npm run build:vercel`, que gera o site estático e a função da API (região São Paulo).
5. As tabelas são criadas sozinhas na primeira requisição (migrações com lock no banco).

### Variáveis de ambiente

Veja [.env.example](.env.example). Em produção as variáveis secretas são `DATABASE_URL` e, se usar, `BRAPI_API_KEY`; as duas ficam nas configurações da Vercel. Nunca coloque o `.env` no Git.

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm test` | testes da API |
| `npm run typecheck` | checagem de tipos da API e do front |
| `npm run build` | build do front-end |
| `npm run build:vercel` | pacote da Vercel em `.vercel/output` |
| `npm start` | inicia a API |

## API

Todas as rotas ficam em `/api`. As marcadas com 🔒 exigem sessão.

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/health` | status |
| POST | `/auth/register` | criar conta |
| POST | `/auth/login` | entrar |
| POST | `/auth/logout` | sair |
| POST | `/auth/logout-all` 🔒 | sair de todos os aparelhos |
| GET | `/auth/me` 🔒 | usuário atual |
| GET | `/market/indicators` | Selic, CDI, IPCA e poupança |
| GET | `/market/status` | se a chave da brapi está configurada e quais ativos funcionam sem ela |
| GET | `/market/search?q=` 🔒 | buscar ativos |
| GET | `/market/quote/:symbol` 🔒 | cotação |
| GET | `/market/history/:symbol` 🔒 | fechamentos dos últimos 3 meses |
| POST | `/simulate/compound` 🔒 | juros compostos |
| POST | `/simulate/fixed-income` 🔒 | comparação de renda fixa |
| GET | `/portfolio` 🔒 | resumo da carteira com posições avaliadas |
| GET | `/portfolio/trades?limit=&before=` 🔒 | histórico de ordens, paginado |
| POST | `/portfolio/orders` 🔒 | comprar ou vender (`{ symbol, side, quantity }`) |
| POST | `/portfolio/reset` 🔒 | zerar a carteira (`{ confirm: "ZERAR" }`) |

## Segurança

Resumo abaixo; o relatório completo (o que foi verificado, corrigido e o que ainda depende de configuração) está em [SECURITY.md](SECURITY.md).

- **Senhas:** scrypt com o custo mínimo da OWASP (N=2^17) e comparação em tempo constante. O login responde igual para e-mail inexistente e senha errada.
- **Sessões:** token opaco (o banco guarda só o SHA-256), cookie `__Host-` HttpOnly, Secure e SameSite=Lax; expiração, logout e "sair de todos os aparelhos".
- **Força bruta:** limites por IP e por conta, guardados no Postgres para valer entre todas as instâncias serverless; campo-armadilha contra robôs no cadastro.
- **CSRF e clickjacking:** verificação de `Origin`, CSP com `frame-ancestors 'none'`.
- **Ordens:** preço definido pelo servidor, transação com trava, cotação desatualizada recusada, limites de quantidade, ativos e ordens por conta.
- **Serviços externos:** URLs fixas no servidor (o usuário só escolhe um código validado por regex), tempo limite, tamanho máximo da resposta, redirecionamentos bloqueados e respostas validadas com zod. A chave da brapi nunca sai do servidor.
- **Cota da brapi:** cache no banco, uma única chamada por vez para o mesmo ativo, memória de erros e teto diário global.
- **Cabeçalhos:** CSP, HSTS, nosniff, Referrer-Policy, Permissions-Policy e COOP no site e na API; respostas da API com `Cache-Control: no-store`.
- **Logs:** sem senhas, cookies, tokens, chaves ou e-mails.
- **Contínuo:** `npm audit` e testes na CI, CodeQL semanal, Dependabot e varredura de segredos do GitHub.

## Testes

58 testes, rodando contra Postgres (PGlite), com o Banco Central e a brapi substituídos por servidores falsos (nenhum teste chama a internet):

- **Contas financeiras:** taxa mensal, juros compostos com e sem aporte, valor real, faixas do IR, ranking da renda fixa e ponto de virada.
- **Dados de mercado:** leitura das séries do Banco Central, cotação, histórico, busca, cache, valor guardado quando a fonte cai, chave ausente, limite da brapi, memória de erros e teto diário.
- **Carteira:** compra, venda, preço médio, lucro realizado, saldo insuficiente, venda a descoberto, cotação desatualizada, ordens simultâneas, isolamento entre usuários, paginação e zerar carteira.
- **Segurança:** autenticação, sessões, limites de tentativas, CSRF, cabeçalhos, tentativa de forçar o preço pelo navegador e chamadas só aos hosts configurados.

A CI roda auditoria de dependências, tipos, testes, build, o pacote da Vercel, um teste de fumaça da imagem Docker e o CodeQL.

## Limitações

- Sem chave da brapi, só PETR4, VALE3, ITUB4 e MGLU3 podem ser negociados.
- Cotações com até 30 minutos de atraso; a ordem executa pelo último preço disponível, sem livro de ofertas, corretagem, emolumentos ou imposto.
- Proventos (dividendos, JCP), desdobramentos e grupamentos não são aplicados à carteira.
- As projeções usam as taxas de hoje mantidas constantes; o futuro vai ser diferente.
- Tesouro Selic sem a taxa de custódia da B3; títulos prefixados e IPCA+ não são simulados.
- Sem recuperação de senha (exigiria um serviço de e-mail).

## Licença

MIT. Veja [LICENSE](LICENSE).
