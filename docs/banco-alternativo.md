# Banco alternativo para operação do placar

Em 30/11/2026 a operação do Suporte passou a usar o Firebase Realtime Database, separado da cota de leituras do Firestore. O login e a hospedagem continuam no mesmo projeto gratuito.

Configure em `.env.local`:

```env
VITE_DATABASE_BACKEND=realtime
VITE_FIREBASE_DATABASE_URL=https://bolao-sesivinhedo-default-rtdb.firebaseio.com
```

Publique `database.rules.json` com `firebase deploy --only database` e a interface com `firebase deploy --only hosting`. As regras autorizam somente o e-mail da conta Suporte, verificado pelo Firebase Authentication. Participantes, consulta e outras contas administrativas permanecem bloqueados.

`src/services/database.js` seleciona o armazenamento. O adaptador mantém o formato dos documentos, preserva timestamps, listas vazias e placares nulos. Lançamentos usam transações condicionais com ETag e repetem a leitura após conflitos, preservando pontos enviados de duas telas. O placar só é confirmado após a gravação no servidor.

O novo banco recebeu o cronograma oficial, equipes, inscrições e regulamentos recuperados dos arquivos locais. Os placares de hoje devem ser conferidos pela organização. Os perfis e palpites completos continuam preservados no Firestore original, sem sobrescrita. O bolão e sua apuração permanecem suspensos. Antes de reabrir participantes, concilie os dados recentes do Firestore e implemente as permissões correspondentes no novo banco.

Os arquivos de recuperação com dados de alunos ficam apenas em `artifacts/rehearsal/realtime-recovery`, ignorado pelo Git. `node scripts/prepare-realtime-recovery.mjs` prepara o arquivo de importação a partir dos backups locais, sem gravar no servidor. A importação inicial foi feita em um banco vazio, com cópia de segurança anterior.

Para validar sem tocar nos dados oficiais, inicie `npm run ensaio` e execute `npm run validar:banco`. O ambiente usa somente os emuladores locais nos projetos `demo-*`. O teste verifica acesso restrito, lançamento, falha de gravação, dois pontos simultâneos e persistência após recarregar.

O plano Spark do Realtime Database permite até 100 conexões simultâneas, 1 GB armazenado e 10 GB de download por mês. A operação atual fica restrita ao Suporte. Consulte os limites atuais em <https://firebase.google.com/pricing>.
