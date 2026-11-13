// Declaracao de tipos para o pacote `ws`.
//
// Origem da ausencia: o pacote `ws` nao publica declaracoes proprias (nao
// possui campo `types`/`typings` nem arquivos .d.ts) e `@types/ws` nao esta
// instalado. Sob `moduleResolution: NodeNext` o import resolve para
// `ws/wrapper.mjs`, que implicitamente teria tipo `any` (erro TS7016).
//
// Solucao compativel com as dependencias atuais, SEM instalar pacotes:
// esta declaracao ambiente cobre apenas o construtor efetivamente usado como
// transporte do Realtime do Supabase, evitando recorrer a `any`.
//
// Alternativa canonica (requer autorizacao para instalar dependencia de
// desenvolvimento): `npm i -D @types/ws` e remocao deste arquivo.
declare module 'ws' {
  import type { WebSocketLikeConstructor } from '@supabase/realtime-js';

  const WebSocket: WebSocketLikeConstructor;
  export default WebSocket;
}
