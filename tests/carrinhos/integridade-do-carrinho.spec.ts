import { test, expect } from '../../src/fixtures';
import { MENSAGENS } from '../../src/dados/mensagens';
import { conferirEstoque } from '../../src/verificacoes';

if (process.env.TESTAR_CONCORRENCIA === '1') {
  const baseURL = new URL(process.env.BASE_URL ?? 'https://serverest.dev');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(baseURL.hostname)) {
    throw new Error('TESTAR_CONCORRENCIA exige BASE_URL de uma ServeRest local isolada');
  }
}

/**
 * A cart is linked to other data: its customer and the products it contains.
 * This suite ensures those relationships remain intact:
 *   - between customers: one customer's actions do not affect another's cart;
 *   - with linked data: products and users cannot disappear or change
 *     underneath an active cart.
 */
test.describe('Integridade entre clientes', { tag: '@regression' }, () => {
  test('concluir a compra de um cliente não afeta o carrinho de outro', async ({
    api,
    adminComProdutos,
    clienteLogado,
    outroClienteLogado,
  }) => {
    // Cart DELETE does not receive an ID: it deletes the cart belonging to the
    // token's user. If this association fails, one customer could delete another's cart.
    const [produto] = adminComProdutos.produtos;
    let idCarrinhoDoOutro: string;

    await test.step('Os dois clientes criam seus carrinhos', async () => {
      const meu = await api.carrinhos.cadastrar(
        [{ idProduto: produto._id, quantidade: 1 }],
        clienteLogado.token,
      );
      expect(meu.status()).toBe(201);

      const doOutro = await api.carrinhos.cadastrar(
        [{ idProduto: produto._id, quantidade: 2 }],
        outroClienteLogado.token,
      );
      expect(doOutro.status()).toBe(201);
      idCarrinhoDoOutro = (await doOutro.jsonSucesso())._id;
    });

    await test.step('O primeiro cliente conclui a compra', async () => {
      const resposta = await api.carrinhos.concluirCompra(clienteLogado.token);
      expect(resposta.status()).toBe(200);
      expect(await resposta.json()).toEqual({ message: MENSAGENS.registroExcluido });
    });

    await test.step('O carrinho do outro cliente continua intacto', async () => {
      const resposta = await api.carrinhos.buscarPorId(idCarrinhoDoOutro);
      expect(resposta.status()).toBe(200);
      expect(await resposta.json()).toEqual({
        _id: idCarrinhoDoOutro,
        idUsuario: outroClienteLogado.idUsuario,
        produtos: [{ idProduto: produto._id, quantidade: 2, precoUnitario: produto.preco }],
        quantidadeTotal: 2,
        precoTotal: produto.preco * 2,
      });

      // The reservation also remains: 1 unit sold plus 2 units reserved.
      await conferirEstoque(api, produto, produto.quantidade - 3);
    });
  });

  test('o estoque reservado por um cliente só volta para venda quando ele cancela', async ({
    api,
    adminComProdutos,
    clienteLogado,
    outroClienteLogado,
  }) => {
    // A sequential (and therefore reliable) version of the last-unit race.
    const [produto] = adminComProdutos.produtos;
    const umaUnidade = [{ idProduto: produto._id, quantidade: 1 }];

    // This also covers the boundary: `stock + 1` is rejected (in the
    // cart-rules tests), while exactly `stock` must be accepted. Using `>`
    // instead of `>=` would cause a failure here.
    await test.step('O primeiro cliente reserva exatamente todo o estoque', async () => {
      const resposta = await api.carrinhos.cadastrar(
        [{ idProduto: produto._id, quantidade: produto.quantidade }],
        clienteLogado.token,
      );
      expect(resposta.status()).toBe(201);
      await conferirEstoque(api, produto, 0);
    });

    await test.step('O outro cliente não consegue comprar nenhuma unidade', async () => {
      const resposta = await api.carrinhos.cadastrar(umaUnidade, outroClienteLogado.token);
      expect(resposta.status()).toBe(400);
      expect(await resposta.json()).toMatchObject({ message: MENSAGENS.estoqueInsuficiente });
    });

    await test.step('O primeiro cliente cancela e o estoque volta', async () => {
      const resposta = await api.carrinhos.cancelarCompra(clienteLogado.token);
      expect(resposta.status()).toBe(200);
      expect(await resposta.json()).toEqual({ message: MENSAGENS.compraCancelada });
      await conferirEstoque(api, produto, produto.quantidade);
    });

    await test.step('Agora o outro cliente consegue comprar', async () => {
      const resposta = await api.carrinhos.cadastrar(umaUnidade, outroClienteLogado.token);
      expect(resposta.status()).toBe(201);
    });
  });
});

test.describe('Concorrência de estoque', { tag: '@regression' }, () => {
  test.skip(
    process.env.TESTAR_CONCORRENCIA !== '1',
    'Cenário opt-in: há uma condição de corrida conhecida na ServeRest 3.2.2.',
  );

  test('não deve vender a última unidade para dois clientes simultaneamente', async ({
    api,
    request,
    adminComProdutos,
    clienteLogado,
    outroClienteLogado,
  }, testInfo) => {
    const baseURL = new URL(testInfo.project.use.baseURL ?? 'http://127.0.0.1:3000');
    expect(['localhost', '127.0.0.1', '[::1]'], 'use uma ServeRest local isolada').toContain(
      baseURL.hostname,
    );
    const [produto] = adminComProdutos.produtos;
    const { _id, ...dados } = produto;
    const atualizacao = await api.produtos.editar(
      _id,
      { ...dados, quantidade: 1 },
      adminComProdutos.token,
    );
    expect(atualizacao.status()).toBe(200);
    await conferirEstoque(api, produto, 1);

    const itens = [{ idProduto: _id, quantidade: 1 }];
    const criarCarrinho = (token: string) =>
      request.post(new URL('/carrinhos', baseURL).toString(), {
        headers: { 'Content-Type': 'application/json', Authorization: token },
        data: { produtos: itens },
        timeout: 10_000,
      });

    const respostas = await Promise.all(
      [clienteLogado.token, outroClienteLogado.token].map(criarCarrinho),
    );

    expect(respostas.map((resposta) => resposta.status()).sort()).toEqual([201, 400]);
    const rejeitada = respostas.find((resposta) => resposta.status() === 400);
    if (!rejeitada) throw new Error('Nenhuma compra foi rejeitada por falta de estoque');
    expect(await rejeitada.json()).toMatchObject({ message: MENSAGENS.estoqueInsuficiente });
    const listas = await Promise.all([
      api.carrinhos.listarDoUsuario(clienteLogado.idUsuario),
      api.carrinhos.listarDoUsuario(outroClienteLogado.idUsuario),
    ]);
    expect(listas.map((lista) => lista.status())).toEqual([200, 200]);
    const carrinhos = await Promise.all(listas.map((lista) => lista.jsonSucesso()));
    expect(carrinhos.map((lista) => lista.quantidade).sort()).toEqual([0, 1]);
    await conferirEstoque(api, produto, 0);
    await Promise.all(respostas.map((resposta) => resposta.dispose()));
  });
});

test.describe('Integridade dos dados vinculados ao carrinho', { tag: '@regression' }, () => {
  test('não deve excluir produto que faz parte de um carrinho', async ({
    api,
    adminComProdutos,
    clienteLogado,
  }) => {
    // If allowed, the cart would reference a product that no longer exists.
    const [produto] = adminComProdutos.produtos;
    const carrinho = await api.carrinhos.cadastrar(
      [{ idProduto: produto._id, quantidade: 1 }],
      clienteLogado.token,
    );
    expect(carrinho.status()).toBe(201);
    const { _id: idCarrinho } = await carrinho.jsonSucesso();

    const resposta = await api.produtos.excluir(produto._id, adminComProdutos.token);

    expect(resposta.status()).toBe(400);
    expect(await resposta.json()).toEqual({
      message: MENSAGENS.produtoEmCarrinho,
      idCarrinhos: [idCarrinho],
    });
    const consulta = await api.produtos.buscarPorId(produto._id);
    expect(consulta.status()).toBe(200);
  });

  test('não deve excluir usuário que tem carrinho', async ({
    api,
    adminComProdutos,
    clienteLogado,
  }) => {
    // If allowed, the cart would have no owner and its stock would remain reserved.
    const [produto] = adminComProdutos.produtos;
    const carrinho = await api.carrinhos.cadastrar(
      [{ idProduto: produto._id, quantidade: 1 }],
      clienteLogado.token,
    );
    expect(carrinho.status()).toBe(201);
    const { _id: idCarrinho } = await carrinho.jsonSucesso();

    const resposta = await api.usuarios.excluir(clienteLogado.idUsuario);

    expect(resposta.status()).toBe(400);
    expect(await resposta.json()).toEqual({
      message: MENSAGENS.usuarioComCarrinho,
      idCarrinho,
    });
    const consulta = await api.usuarios.buscarPorId(clienteLogado.idUsuario);
    expect(consulta.status()).toBe(200);
  });

  test('o carrinho mantém o preço do momento da compra quando o produto muda de preço', async ({
    api,
    adminComProdutos,
    clienteLogado,
  }) => {
    // The API's business rule keeps the price "locked" in the cart.
    // If this changes, the customer could pay a different price than expected.
    const [produto] = adminComProdutos.produtos;
    let idCarrinho: string;

    await test.step('Cliente coloca 2 unidades no carrinho', async () => {
      const resposta = await api.carrinhos.cadastrar(
        [{ idProduto: produto._id, quantidade: 2 }],
        clienteLogado.token,
      );
      expect(resposta.status()).toBe(201);
      idCarrinho = (await resposta.jsonSucesso())._id;
    });

    await test.step('Administrador aumenta o preço do produto', async () => {
      // PUT replaces the entire product: keep its name, description, and current
      // stock (after reserving 2 units), and change only the price.
      const produtoComNovoPreco = {
        nome: produto.nome,
        descricao: produto.descricao,
        preco: produto.preco + 500,
        quantidade: produto.quantidade - 2,
      };
      const resposta = await api.produtos.editar(
        produto._id,
        produtoComNovoPreco,
        adminComProdutos.token,
      );
      expect(resposta.status()).toBe(200);
      expect(await resposta.json()).toEqual({ message: MENSAGENS.registroAlterado });
    });

    await test.step('O carrinho continua com o preço original', async () => {
      const resposta = await api.carrinhos.buscarPorId(idCarrinho);
      expect(resposta.status()).toBe(200);
      expect(await resposta.json()).toMatchObject({
        produtos: [{ idProduto: produto._id, quantidade: 2, precoUnitario: produto.preco }],
        precoTotal: produto.preco * 2,
      });
    });
  });
});
