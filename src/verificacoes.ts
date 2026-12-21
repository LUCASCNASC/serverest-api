import { expect } from '@playwright/test';
import type { ServeRest } from './api/serverest';
import type { ConteudoDoToken, ProdutoCadastrado } from './tipos';

/** Fetches a product from the API and checks its stock quantity. */
export async function conferirEstoque(
  api: ServeRest,
  produto: ProdutoCadastrado,
  quantidadeEsperada: number,
) {
  const resposta = await api.produtos.buscarPorId(produto._id);
  expect(resposta.status()).toBe(200);

  const { quantidade } = await resposta.jsonSucesso();
  expect(quantidade, `estoque de "${produto.nome}"`).toBe(quantidadeEsperada);
}

/** Decodes the middle (payload) part of a "Bearer <jwt>" token. */
export function lerConteudoDoJwt(authorization: string): ConteudoDoToken {
  const payload = authorization.replace('Bearer ', '').split('.')[1];
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as ConteudoDoToken;
}
