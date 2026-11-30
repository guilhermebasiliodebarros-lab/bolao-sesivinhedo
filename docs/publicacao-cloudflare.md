# Publicação oficial no Cloudflare Pages

Site oficial: https://bolao-sesivinhedo.pages.dev/#admin

O projeto Pages `bolao-sesivinhedo` deve publicar a branch `main`, com comando `npm run build` e diretório de saída `dist`. O arquivo `.env.local` deste computador não é enviado pelo Git.

O build de produção usa obrigatoriamente o Supabase. O endereço do projeto Interclasse e a chave **publicável** têm valores padrão versionados em `src/config/databaseSettings.js`. A autorização continua nas políticas RLS e exige a conta Suporte. Nunca adicione senhas do banco, chaves secretas ou `service_role` ao frontend.

As seis variáveis `VITE_FIREBASE_*` de autenticação em `.env.example` continuam necessárias no ambiente de build do Cloudflare para manter o login existente. Firestore e Cloud Functions não são inicializados na operação Supabase.

Para publicar pela integração Git, faça commit e push na branch `main` e confira o resultado em Workers & Pages > bolao-sesivinhedo > Deployments. Para publicar manualmente o build local, depois de autenticar o Wrangler na conta que contém o projeto:

```powershell
npm run build
npx wrangler@4.169.1 pages deploy dist --project-name bolao-sesivinhedo --branch main
```

Confira `/version.json` e os arquivos servidos no domínio `pages.dev` após cada publicação. Publicar no Firebase Hosting não atualiza o Cloudflare Pages.
