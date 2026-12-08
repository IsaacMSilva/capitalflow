# Segurança do capitalflow

Relatório da auditoria feita em 08/12/2026, antes da primeira publicação. Nenhum sistema é invulnerável; este documento diz o que foi verificado, o que foi corrigido e o que ainda depende de configuração externa.

**Como reportar uma vulnerabilidade:** abra um [alerta privado de segurança](https://github.com/IsaacMSilva/capitalflow/security/advisories/new) no GitHub. Não publique detalhes em issues abertas.

## A. Vulnerabilidades encontradas

A base de autenticação veio do nexora, já auditado. Os itens abaixo são os riscos próprios do capitalflow, encontrados durante o desenvolvimento e a revisão.

| # | Vulnerabilidade | Gravidade | Onde | Impacto possível |
| --- | --- | --- | --- | --- |
| 1 | Preço da ordem aceito do navegador | Alta | `portfolio/portfolio.ts` | Qualquer pessoa compraria a R$ 0,01 mandando o preço na requisição |
| 2 | Corrida entre ordens simultâneas | Alta | `portfolio/portfolio.ts` | Duas compras ao mesmo tempo gastariam o mesmo saldo (saldo negativo) |
| 3 | Esgotamento da cota da brapi | Média | `market/service.ts` | Uma conta (ou várias) consultando ativos sem parar gastaria a cota do dono e derrubaria as cotações para todos |
| 4 | SSRF pela rota de cotação | Média | `market/brapi.ts`, `market/http.ts` | Um código de ativo malicioso poderia mudar o endereço chamado pelo servidor |
| 5 | Ordem com cotação velha | Média | `portfolio/portfolio.ts` | Com a fonte fora do ar, a ordem usaria um preço antigo guardado no cache |
| 6 | Resposta de terceiros sem limite e sem validação | Média | `market/http.ts` | Uma resposta enorme ou fora do formato poderia travar a função ou quebrar a carteira |
| 7 | Erros repetidos martelando a brapi | Baixa | `market/service.ts` | Ativo sem chave ou inexistente gerava nova chamada (e erro 429) a cada visita |
| 8 | Banco Central respondendo 304 sem corpo | Baixa (disponibilidade) | `market/bcb.ts` | O painel ficava sem taxas de forma intermitente |
| 9 | Sem tetos por conta (ativos, ordens, quantidade) | Baixa | `portfolio/portfolio.ts` | Uma conta poderia encher o banco de ordens |
| 10 | Zerar a carteira com um clique só | Baixa | `routes/portfolio.ts` | Perda do histórico por engano ou por uma requisição forjada |

Varredura de segredos: nenhuma senha, token ou chave no código nem no histórico do Git. A chave da brapi e a senha do banco só existem em variáveis de ambiente; o `.env` e o `.env.local` são ignorados pelo Git.

## B. Correções realizadas

| # | Correção | Arquivos |
| --- | --- | --- |
| 1 | A API lê só código, lado e quantidade (qualquer outro campo, como um preço, é descartado pelo zod); o preço vem da cotação buscada pelo servidor | `routes/portfolio.ts`, `portfolio/portfolio.ts` |
| 2 | Ordem em transação com `SELECT … FOR UPDATE` na carteira; `CHECK (cash_cents >= 0)` no banco como segunda barreira | `portfolio/portfolio.ts`, `db.ts` |
| 3 | Cache no banco (cotação 15 min, histórico 6 h, busca 24 h), uma chamada por vez para a mesma chave e teto diário global de chamadas (`BRAPI_DAILY_LIMIT`, guardado no Postgres) | `market/cache.ts`, `market/service.ts` |
| 4 | Hosts fixos na configuração; código do ativo validado por `^[A-Z]{4}\d{1,2}$` e enviado só como parâmetro da URL (montada com `URL`/`searchParams`); redirecionamentos bloqueados | `market/brapi.ts`, `market/http.ts` |
| 5 | Ordem recusada (503) quando a cotação não pôde ser atualizada | `portfolio/portfolio.ts` |
| 6 | Tempo limite de 8 s, resposta de no máximo 2 MB, validação com zod; o corpo cru nunca é repassado ao usuário | `market/http.ts`, `market/bcb.ts`, `market/brapi.ts` |
| 7 | Memória de 10 minutos para "ativo não existe" e "precisa de chave" | `market/service.ts` |
| 8 | Consulta por intervalo de datas em vez de `/ultimos/N`; se a fonte falhar, mostra o último valor guardado avisando que pode estar desatualizado | `market/bcb.ts`, `market/cache.ts` |
| 9 | Até 30 ativos, 5.000 ordens e 1.000.000 de unidades por ativo; limites de ordens (120/h), consultas (300/10 min) e simulações (60/min) | `portfolio/portfolio.ts`, rotas |
| 10 | Zerar exige o corpo `{ "confirm": "ZERAR" }` (a tela pede para digitar a palavra) e passa pela checagem de origem | `routes/portfolio.ts`, `PortfolioPage.tsx` |

Testes executados: 58 testes automáticos contra Postgres, com o Banco Central e a brapi simulados (nenhum teste chama serviço externo), typecheck, `npm audit` (0 vulnerabilidades) e build do pacote da Vercel.

## C. Proteções implementadas

- **Backend/APIs:** validação com zod em todas as entradas, consultas parametrizadas, limite de 100 KB em JSON, erros sem detalhes internos, `x-powered-by` desligado, rotas desconhecidas respondem 404.
- **Dinheiro:** valores em centavos (`BIGINT`), sem erro de arredondamento; preço sempre do servidor.
- **Serviços externos:** hosts fixos, tempo limite, tamanho máximo, sem redirecionamentos, respostas validadas, chave da brapi só no servidor (nunca no navegador nem nos logs).
- **Frontend:** React escapa todo texto exibido (sem `dangerouslySetInnerHTML`), CSP sem scripts de terceiros, confirmação antes de zerar a carteira.
- **Banco:** Postgres gerenciado (Neon) com TLS obrigatório; credencial só em variável de ambiente; cada consulta filtrada pelo usuário da sessão.
- **Autenticação:** scrypt (OWASP), sessões opacas com expiração, cookie `__Host-` HttpOnly/Secure/SameSite=Lax, logout e logout geral, respostas iguais para e-mail inexistente e senha errada, limites por IP e por conta, campo-armadilha no cadastro.
- **Infraestrutura:** HTTPS obrigatório (HSTS de 2 anos), CSP, `frame-ancestors 'none'`, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, COOP/CORP; função e banco em São Paulo.
- **Dependências:** `npm audit` na CI, Dependabot (alertas, correções automáticas e PRs semanais), CodeQL semanal com regras `security-extended`, varredura de segredos com bloqueio de push no GitHub.
- **Monitoramento:** logs estruturados (pino) de logins recusados, rate limit atingido e falhas das fontes de dados que chegam ao usuário (inclusive o teto diário da brapi), sem senhas, cookies, tokens, chaves ou e-mails.

## D. O que depende do dono do projeto

| Item | Por quê | Como fazer |
| --- | --- | --- |
| Chave da brapi | Sem ela só 4 ativos funcionam | Criar em https://brapi.dev/dashboard e salvar como `BRAPI_API_KEY` na Vercel |
| Ajustar `BRAPI_DAILY_LIMIT` | O padrão (300/dia) é conservador | Conferir a cota do plano na brapi e definir o valor na Vercel |
| Usuário do banco com privilégio mínimo | O app usa o papel dono do banco, que também pode alterar tabelas | No console do Neon, criar um papel só com SELECT/INSERT/UPDATE/DELETE e trocar a `DATABASE_URL` |
| Backups | O Neon restaura para um ponto no tempo, com janela que depende do plano | Conferir a janela no console; para cópias externas, agendar `pg_dump` |
| WAF e proteção contra robôs | A Vercel já mitiga DDoS de rede; regras próprias são configuradas no painel | Vercel → projeto → Firewall: regra de rate limit para `/api/auth/*` e Bot Protection |
| MFA | O app não tem MFA; as contas que controlam o app são as mais valiosas | Ativar dois fatores no GitHub, na Vercel, no Neon e na brapi |
| Proteção da branch `main` | Exigir CI verde antes de publicar | GitHub → Settings → Branches → regra para `main` |
| Recuperação de senha | Exige serviço de e-mail e domínio próprio | Contratar um provedor de e-mail e implementar o fluxo com token de uso único |
| Alertas de disponibilidade | Avisar se o site ou as fontes caírem | Monitor externo chamando `/api/health` e `/api/market/indicators` |

## E. Riscos restantes

- **DDoS de grande volume:** nenhum app está imune; a mitigação depende da Vercel e do plano contratado.
- **Cota da brapi:** o teto diário protege a cota, mas, quando ele é atingido, novas cotações param até o dia seguinte (o app mostra o último valor guardado e recusa ordens).
- **Uma chamada por vez é por instância:** em serverless, instâncias diferentes podem buscar o mesmo ativo ao mesmo tempo; o cache e o teto diário limitam o efeito.
- **Dependência de terceiros:** se o Banco Central ou a brapi mudarem o formato das respostas, a validação recusa os dados e o app mostra o último valor guardado, mas a função fica degradada até o código ser ajustado.
- **Custo de CPU no login:** o scrypt é caro de propósito; os limites por IP e por conta reduzem o abuso, e o Firewall da Vercel completaria a proteção.
- **`style-src 'unsafe-inline'`:** necessário para estilos inline dos gráficos em SVG. Scripts inline continuam bloqueados.
- **Sem recuperação de senha e sem verificação de e-mail.**
- **Plano Hobby da Vercel:** é para uso não comercial; para um produto com clientes, migrar para o plano Pro.

## F. Classificação por área

| Área | Situação |
| --- | --- |
| Injeção (SQL, comandos, caminhos) | Protegida e testada |
| XSS e clickjacking | Protegida e testada |
| CSRF | Protegida e testada |
| SSRF | Protegida e testada (hosts fixos, código validado, sem redirecionamentos) |
| RCE | Não aplicável (o servidor não executa código nem arquivos do usuário) |
| Autenticação e sessões | Protegida e testada |
| Força bruta e credential stuffing | Protegida e testada |
| Autorização e controle de acesso | Protegida e testada (isolamento entre contas testado) |
| Lógica de negócio (preço, saldo, concorrência) | Protegida e testada |
| Uploads | Não aplicável (o app não recebe arquivos) |
| Cabeçalhos e HTTPS | Protegida e testada |
| Dependências e análise de código | Protegida e testada (CI, CodeQL, Dependabot) |
| Segredos | Protegida e testada (sem segredos no código; varredura ativa) |
| Integrações externas e cota | Protegida e testada (cache, teto diário, tempo limite) |
| Banco de dados | Parcialmente protegida (falta o papel com privilégio mínimo) |
| Backups | Pendente de configuração externa |
| WAF, robôs e DDoS | Pendente de configuração externa |
| MFA e recuperação de senha | Pendente de configuração externa |
| Painel administrativo | Não aplicável (o app não tem área de administrador) |
| Monitoramento e alertas | Parcialmente protegida (logs prontos; alertas pendentes) |

## Resposta a incidentes

1. **Chave da brapi vazada:** gere outra no painel da brapi, apague a antiga, atualize `BRAPI_API_KEY` na Vercel e faça um novo deploy.
2. **Senha do banco vazada:** no console do Neon, gere uma nova senha para o papel; atualize `DATABASE_URL` na Vercel e faça um novo deploy.
3. **Derrubar todas as sessões:** rode `DELETE FROM sessions;` no console SQL do Neon. Todos precisarão entrar de novo.
4. **Deploy com problema:** Vercel → Deployments → escolha o anterior → **Promote to Production** (ou `vercel rollback`).
5. **Investigar:** Vercel → projeto → Logs, filtrando por `login recusado`, `rate limit atingido` ou `upstream_unavailable` (falhas do Banco Central e da brapi, com o motivo no campo `detail`).
6. **Comunicar:** se dados de usuários forem expostos, avise as pessoas afetadas com o que aconteceu, o que foi feito e o que elas devem fazer (trocar a senha).

## Manutenção contínua

- **A cada push:** a CI roda `npm audit`, typecheck, os testes, os builds e o CodeQL. Não publique se algo falhar.
- **Toda semana:** revise os PRs do Dependabot e os alertas em Security no GitHub.
- **Todo mês:** confira os logs da Vercel, o consumo da cota da brapi e quem tem acesso à Vercel, ao GitHub, ao Neon e à brapi.
- **Ao mudar código de autenticação, ordens ou chamadas externas:** acrescente um teste em `apps/api/test/`.
