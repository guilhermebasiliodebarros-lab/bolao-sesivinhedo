# Integração do Supabase Interclasse

O banco ativo do placar é o projeto `sfzwzztusexnwiqrqkti`. O site oficial está no Cloudflare Pages, em https://bolao-sesivinhedo.pages.dev, e usa a conta Suporte existente do Firebase Authentication. O projeto Supabase mantém o plano Free. Veja [publicação oficial](publicacao-cloudflare.md).

Configure `.env.local` com `VITE_DATABASE_BACKEND=supabase`, `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`. A chave precisa começar com `sb_publishable_`. Senhas do Postgres e chaves administrativas nunca devem usar o prefixo `VITE_` nem entrar no código do site.

Em Supabase → Authentication → Sign In / Providers → Third-Party Auth, está configurado o projeto Firebase `bolao-sesivinhedo`. A conta Suporte possui a custom claim `role: authenticated`, necessária para esse vínculo. O cliente renova o token quando encontra uma sessão anterior sem a claim.

As políticas de RLS verificam o e-mail, o UID, o emissor e a audiência do token, restringindo as tabelas ao Suporte. As funções RPC de operação usam `SECURITY INVOKER` e exigem a conta Suporte. O auxiliar de autorização fica em esquema privado.

A migração em `supabase/migrations` cria três tabelas. `interclasse_documents` guarda cada registro preservando o formato anterior. `interclasse_state` contém a revisão global. `interclasse_deleted_documents` permite sincronizar exclusões. As funções RPC leem documentos específicos ou alterações desde uma revisão e gravam lotes com comparação de revisão e bloqueio transacional. Um conflito faz o cliente repetir a operação, preservando pontos enviados ao mesmo tempo. Cada lançamento transfere os registros envolvidos, sem baixar e regravar todo o banco.

O navegador consulta alterações a cada dois segundos enquanto a tela está visível e online. As telas compartilham essa consulta e encerram o timer quando não há assinantes. As pontuações só são exibidas como confirmadas após a gravação no servidor.

Com o painel carregado, as transações usam a cópia completa confirmada pelo feed e enviam somente a gravação dos documentos alterados. A revisão global continua sendo comparada pelo servidor; em caso de conflito, o cliente relê os registros necessários. Leituras simultâneas da transação são agrupadas. A confirmação atualiza as telas imediatamente, sem aguardar outra consulta; respostas antigas não podem substituir um placar mais recente. Ao encerrar a última assinatura, a cópia local é descartada.

O botão **Forçar encerramento**, em Ao vivo e no Modo árbitro, pede o resultado final e um motivo. Ele permite concluir uma partida com parciais inconsistentes, preservando o registro anterior em um evento `forced-closure`; resultados finais inválidos e revisões desatualizadas continuam bloqueados. A gravação encerra a partida, para o cronômetro e remove somente esse jogo da seleção da TV. Linhas opcionais de parciais em 0 × 0 são ignoradas no encerramento normal. Reabrir a partida restaura sua disponibilidade para o placar.

Para a transferência inicial, o Realtime Database foi colocado em leitura, exportado pelo CLI e convertido em CSV para importação na tabela de documentos. Backups, recibos e dados de alunos ficam em `artifacts/rehearsal/supabase-migration`, ignorado pelo Git. O Firestore e seus palpites anteriores foram preservados. O bolão e o processamento de ranking continuam suspensos até uma conciliação e reabertura explícita.

Validação: `npm test`, `npm run lint` e `npm run build`. Os testes de transações simulam duas gravações simultâneas, repetição após conflito, falhas de permissão e sincronização de alterações e exclusões. Também foi executado no SQL Editor um teste transacional com o papel `authenticated`, incluindo autorização do Suporte, bloqueio de outra conta, comparação de revisão, leitura e exclusão de um registro fictício, seguido de rollback.

O ambiente `npm run ensaio` permanece isolado em emuladores locais. Mesmo com o backend de produção configurado como Supabase, o modo `rehearsal` usa os dados fictícios locais.

## Link de consulta das equipes

Aplique a migração `20261201160000_interclasse_team_consultation.sql` ao Supabase antes de publicar a interface. Entre com a conta Suporte e abra **Link de consulta → Copiar link de consulta**. As equipes abrem esse endereço sem conta e podem alternar entre **Calendário**, **Classificações**, **Regulamentos** e **Estatísticas**.

O identificador gerado pelo banco acompanha o link e permite acessar somente os campos das quatro telas. As estatísticas mostram o primeiro nome e a equipe dos atletas com gols ou pontos registrados.
