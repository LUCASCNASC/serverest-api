import { test, expect } from '../../src/fixtures';
import { novoProduto, novoUsuarioAdministrador } from '../../src/dados/fabrica';
import { MENSAGENS } from '../../src/dados/mensagens';
import { conferirEstoque } from '../../src/verificacoes';
import type { ServeRest } from '../../src/api/serverest';
import type { Carrinho, ItemDoCarrinho, ProdutoCadastrado } from '../../src/tipos';

/**
 * ServeRest's main business flow:
 *   1. register a user -> 2. log in (token) -> 3. create products (IDs)
 *   -> 4. create, inspect, and close the cart.
 *
 * Steps 1 to 3 run in beforeEach and populate the variables below, which are
 * used in step 4. Since the database is cleared nightly, all data is created
 * here on every run.
 *
 * Tags:
 *   @desafio-tecnico -> the required flow specified by the technical challenge;
 *   @regression      -> included in the full test suite;
 *   @critical        -> scenarios repeated in the weekly flakiness investigation.
 */
test.describe('Fluxo de compra', { tag: ['@desafio-tecnico', '@regression', '@critical'] }, () => {
  let idUsuario: string;
  let token: string;
  let produtos: ProdutoCadastrado[];

  test.beforeEach(async ({ api, massa }) => {
    const usuario = novoUsuarioAdministrador();

    await test.step('1. Cadastrar um novo usuário administrador', async () => {
      const resposta = await api.usuarios.cadastrar(usuario);
      expect(resposta.status()).toBe(201);

      const corpo = await resposta.jsonSucesso();
      expect(corpo).toEqual({
        message: MENSAGENS.cadastroComSucesso,
        _id: expect.any(String),
      });

      idUsuario = corpo._id;
      massa.guardarUsuario(idUsuario);
    });

    await test.step('2. Fazer login com o usuário criado e guardar o token', async () => {
      const resposta = await api.login.entrar(usuario.email, usuario.password);
      expect(resposta.status()).toBe(200);

      const corpo = await resposta.jsonSucesso();
      expect(corpo.message).toBe(MENSAGENS.loginComSucesso);
      expect(corpo.authorization).toMatch(/^Bearer \S+$/);

      token = corpo.authorization;
      massa.guardarToken(idUsuario, token);
    });

    await test.step('3. Cadastrar com o token os produtos da compra', async () => {
      produtos = [];
      for (const produto of [novoProduto(), novoProduto()]) {
        const resposta = await api.produtos.cadastrar(produto, token);
        expect(resposta.status()).toBe(201);

        const corpo = await resposta.jsonSucesso();
        expect(corpo).toEqual({
          message: MENSAGENS.cadastroComSucesso,
          _id: expect.any(String),
        });

        massa.guardarProduto(corpo._id, token);
        produtos.push({ ...produto, _id: corpo._id });
      }
    });
  });

  test('deve criar, consultar e concluir a compra, mantendo o estoque baixado', async ({ api }) => {
    const [produtoA, produtoB] = produtos;
    const itens: ItemDoCarrinho[] = [
      { idProduto: produtoA._id, quantidade: 2 },
      { idProduto: produtoB._id, quantidade: 1 },
    ];

    const idCarrinho = await criarCarrinho(api, itens);
    await consultarCarrinho(api, idCarrinho, itens);

    await test.step('Estoque é reservado ao criar o carrinho', async () => {
      await conferirEstoque(api, produtoA, produtoA.quantidade - 2);
      await conferirEstoque(api, produtoB, produtoB.quantidade - 1);
    });

    await test.step('4.3 Concluir a compra (DELETE /carrinhos/concluir-compra)', async () => {
      const resposta = await api.carrinhos.concluirCompra(token);
      expect(resposta.status()).toBe(200);
      // The status alone is not enough: the API also returns 200 when there is
      // NO cart to delete. The message confirms that the cart was deleted.
      expect(await resposta.json()).toEqual({ message: MENSAGENS.registroExcluido });
    });

    await garantirQueCarrinhoFoiExcluido(api, idCarrinho);

    await test.step('Estoque continua baixado após concluir a compra', async () => {
      await conferirEstoque(api, produtoA, produtoA.quantidade - 2);
      await conferirEstoque(api, produtoB, produtoB.quantidade - 1);
    });
  });

  test('deve criar, consultar e cancelar a compra, devolvendo o estoque', async ({ api }) => {
    const [produtoA, produtoB] = produtos;
    const itens: ItemDoCarrinho[] = [
      { idProduto: produtoA._id, quantidade: 3 },
      { idProduto: produtoB._id, quantidade: 1 },
    ];

    const idCarrinho = await criarCarrinho(api, itens);
    await consultarCarrinho(api, idCarrinho, itens);

    await test.step('Estoque é reservado ao criar o carrinho', async () => {
      await conferirEstoque(api, produtoA, produtoA.quantidade - 3);
      await conferirEstoque(api, produtoB, produtoB.quantidade - 1);
    });

    await test.step('4.3 Cancelar a compra (DELETE /carrinhos/cancelar-compra)', async () => {
      const resposta = await api.carrinhos.cancelarCompra(token);
      expect(resposta.status()).toBe(200);
      expect(await resposta.json()).toEqual({ message: MENSAGENS.compraCancelada });
    });

    await garantirQueCarrinhoFoiExcluido(api, idCarrinho);

    await test.step('Estoque volta ao valor original após cancelar a compra', async () => {
      await conferirEstoque(api, produtoA, produtoA.quantidade);
      await conferirEstoque(api, produtoB, produtoB.quantidade);
    });
  });

  // ---------------------------------------------------------------------------
  // Steps shared by the two tests above. They stay inside describe so they can
  // access the token, user, and products created in beforeEach.
  // ---------------------------------------------------------------------------

  async function criarCarrinho(api: ServeRest, itens: ItemDoCarrinho[]) {
    return test.step('4.1 Criar o carrinho com o token e os IDs dos produtos', async () => {
      const resposta = await api.carrinhos.cadastrar(itens, token);
      expect(resposta.status()).toBe(201);

      const corpo = await resposta.jsonSucesso();
      expect(corpo).toEqual({
        message: MENSAGENS.cadastroComSucesso,
        _id: expect.any(String),
      });

      return corpo._id;
    });
  }

  async function consultarCarrinho(api: ServeRest, idCarrinho: string, itens: ItemDoCarrinho[]) {
    // Calculate the expected cart from the submitted items: unit prices come
    // from the products, and totals are the sum of the item values.
    const carrinhoEsperado: Carrinho = {
      _id: idCarrinho,
      idUsuario,
      produtos: itens.map((item) => ({
        ...item,
        precoUnitario: precoDoProduto(item.idProduto),
      })),
      quantidadeTotal: itens.reduce((total, item) => total + item.quantidade, 0),
      precoTotal: itens.reduce(
        (total, item) => total + item.quantidade * precoDoProduto(item.idProduto),
        0,
      ),
    };

    await test.step('4.2 Consultar o carrinho pelo ID (GET /carrinhos/{id})', async () => {
      const resposta = await api.carrinhos.buscarPorId(idCarrinho);
      expect(resposta.status()).toBe(200);
      expect(await resposta.json()).toEqual(carrinhoEsperado);
    });

    await test.step('4.2 Listar os carrinhos do usuário (GET /carrinhos?idUsuario=)', async () => {
      const resposta = await api.carrinhos.listarDoUsuario(idUsuario);
      expect(resposta.status()).toBe(200);
      expect(await resposta.json()).toEqual({ quantidade: 1, carrinhos: [carrinhoEsperado] });
    });
  }

  async function garantirQueCarrinhoFoiExcluido(api: ServeRest, idCarrinho: string) {
    await test.step('Carrinho não existe mais após o DELETE', async () => {
      const porId = await api.carrinhos.buscarPorId(idCarrinho);
      expect(porId.status()).toBe(400);
      expect(await porId.json()).toEqual({ message: MENSAGENS.carrinhoNaoEncontrado });

      const doUsuario = await api.carrinhos.listarDoUsuario(idUsuario);
      expect(doUsuario.status()).toBe(200);
      expect(await doUsuario.json()).toEqual({ quantidade: 0, carrinhos: [] });
    });
  }

  function precoDoProduto(idProduto: string) {
    const produto = produtos.find((p) => p._id === idProduto);
    if (!produto) throw new Error(`Produto ${idProduto} não foi cadastrado neste teste`);
    return produto.preco;
  }
});
