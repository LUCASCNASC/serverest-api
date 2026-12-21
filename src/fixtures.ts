import { test as base, expect } from '@playwright/test';
import { ServeRest } from './api/serverest';
import { novoProduto, novoUsuarioAdministrador, novoUsuarioComum } from './dados/fabrica';
import { MassaDeTeste, reportarFalhasDeLimpeza } from './massa';
import type { ProdutoCadastrado, Usuario } from './tipos';

/** A registered and authenticated user. */
interface UsuarioLogado {
  dados: Usuario;
  idUsuario: string;
  token: string;
}

/** An authenticated administrator who has already created products (10 units each). */
interface AdminComProdutos extends UsuarioLogado {
  produtos: ProdutoCadastrado[];
}

type Fixtures = {
  api: ServeRest;
  massa: MassaDeTeste;
  adminLogado: UsuarioLogado;
  adminComProdutos: AdminComProdutos;
  clienteLogado: UsuarioLogado;
  /** A second customer for scenarios involving multiple buyers. */
  outroClienteLogado: UsuarioLogado;
};

/** Precondition: registers and logs in the user, recording resources for cleanup. */
async function cadastrarELogar(api: ServeRest, massa: MassaDeTeste, usuario: Usuario) {
  const cadastro = await api.usuarios.cadastrar(usuario);
  expect(cadastro.status(), 'pré-condição: cadastrar usuário').toBe(201);
  const { _id: idUsuario } = await cadastro.jsonSucesso();
  massa.guardarUsuario(idUsuario);

  const login = await api.login.entrar(usuario.email, usuario.password);
  expect(login.status(), 'pré-condição: fazer login').toBe(200);
  const { authorization: token } = await login.jsonSucesso();
  massa.guardarToken(idUsuario, token);

  return { dados: usuario, idUsuario, token };
}

export const test = base.extend<Fixtures>({
  api: async ({ request }, use) => {
    await use(new ServeRest(request));
  },

  massa: async ({ api }, use, testInfo) => {
    const massa = new MassaDeTeste();
    await use(massa);
    await reportarFalhasDeLimpeza(await massa.limpar(api), testInfo);
  },

  // The fixtures below provide preconditions: registration, login, and product
  // creation are only setup for the behavior under test. The purchase flow and
  // user suite validate those steps in detail.

  adminLogado: async ({ api, massa }, use) => {
    await use(await cadastrarELogar(api, massa, novoUsuarioAdministrador()));
  },

  adminComProdutos: async ({ api, massa, adminLogado }, use) => {
    const produtos: ProdutoCadastrado[] = [];
    for (const produto of [novoProduto(), novoProduto()]) {
      const resposta = await api.produtos.cadastrar(produto, adminLogado.token);
      expect(resposta.status(), 'pré-condição: cadastrar produto').toBe(201);
      const { _id } = await resposta.jsonSucesso();
      massa.guardarProduto(_id, adminLogado.token);
      produtos.push({ ...produto, _id });
    }

    await use({ ...adminLogado, produtos });
  },

  clienteLogado: async ({ api, massa }, use) => {
    await use(await cadastrarELogar(api, massa, novoUsuarioComum()));
  },

  outroClienteLogado: async ({ api, massa }, use) => {
    await use(await cadastrarELogar(api, massa, novoUsuarioComum()));
  },
});

export { expect };
