import type { APIRequestContext, APIResponse } from '@playwright/test';
import type {
  Carrinho,
  ItemDoCarrinho,
  ListaDeCarrinhos,
  ListaDeProdutos,
  ListaDeUsuarios,
  Produto,
  ProdutoCadastrado,
  RespostaComMensagem,
  RespostaDeCadastro,
  RespostaDeLogin,
  Usuario,
  UsuarioCadastrado,
} from '../tipos';

// One class per API resource. These classes only send requests and return raw
// responses; the tests decide what is correct through their assertions.
// The token is always passed as a parameter so its origin and destination
// remain explicit in each test.

/**
 * The raw body may represent either a success or an error. Use `jsonSucesso()`
 * to access the expected success type; it rejects unsuccessful HTTP responses.
 * These types describe the expected contract but do not validate it at runtime.
 */
type Resposta<CorpoDeSucesso> = Omit<APIResponse, 'json'> & {
  json(): Promise<unknown>;
  jsonSucesso(): Promise<CorpoDeSucesso>;
};

async function tipada<CorpoDeSucesso>(
  promessa: Promise<APIResponse>,
): Promise<Resposta<CorpoDeSucesso>> {
  const resposta = await promessa;
  return Object.assign(resposta, {
    async jsonSucesso(): Promise<CorpoDeSucesso> {
      if (!resposta.ok()) {
        throw new Error(`Esperada resposta de sucesso, recebida HTTP ${resposta.status()}`);
      }
      return (await resposta.json()) as CorpoDeSucesso;
    },
  });
}

function cabecalhoDeAutorizacao(token?: string): Record<string, string> {
  return token ? { Authorization: token } : {};
}

class UsuariosApi {
  constructor(private readonly request: APIRequestContext) {}

  listar() {
    return tipada<ListaDeUsuarios>(this.request.get('/usuarios'));
  }

  cadastrar(usuario: Usuario) {
    return tipada<RespostaDeCadastro>(this.request.post('/usuarios', { data: usuario }));
  }

  buscarPorId(idUsuario: string) {
    return tipada<UsuarioCadastrado>(this.request.get(`/usuarios/${idUsuario}`));
  }

  editar(idUsuario: string, usuario: Usuario) {
    return tipada<RespostaComMensagem>(
      this.request.put(`/usuarios/${idUsuario}`, { data: usuario }),
    );
  }

  excluir(idUsuario: string) {
    return tipada<RespostaComMensagem>(this.request.delete(`/usuarios/${idUsuario}`));
  }
}

class LoginApi {
  constructor(private readonly request: APIRequestContext) {}

  entrar(email: string, password: string) {
    return tipada<RespostaDeLogin>(this.request.post('/login', { data: { email, password } }));
  }
}

class ProdutosApi {
  constructor(private readonly request: APIRequestContext) {}

  listar() {
    return tipada<ListaDeProdutos>(this.request.get('/produtos'));
  }

  cadastrar(produto: Produto, token: string) {
    return tipada<RespostaDeCadastro>(
      this.request.post('/produtos', {
        data: produto,
        headers: cabecalhoDeAutorizacao(token),
      }),
    );
  }

  buscarPorId(idProduto: string) {
    return tipada<ProdutoCadastrado>(this.request.get(`/produtos/${idProduto}`));
  }

  editar(idProduto: string, produto: Produto, token: string) {
    return tipada<RespostaComMensagem>(
      this.request.put(`/produtos/${idProduto}`, {
        data: produto,
        headers: cabecalhoDeAutorizacao(token),
      }),
    );
  }

  excluir(idProduto: string, token: string) {
    return tipada<RespostaComMensagem>(
      this.request.delete(`/produtos/${idProduto}`, {
        headers: cabecalhoDeAutorizacao(token),
      }),
    );
  }
}

class CarrinhosApi {
  constructor(private readonly request: APIRequestContext) {}

  /** The token is optional only to allow testing this request without authentication. */
  cadastrar(produtos: ItemDoCarrinho[], token?: string) {
    return tipada<RespostaDeCadastro>(
      this.request.post('/carrinhos', {
        data: { produtos },
        headers: cabecalhoDeAutorizacao(token),
      }),
    );
  }

  buscarPorId(idCarrinho: string) {
    return tipada<Carrinho>(this.request.get(`/carrinhos/${idCarrinho}`));
  }

  listarDoUsuario(idUsuario: string) {
    return tipada<ListaDeCarrinhos>(this.request.get('/carrinhos', { params: { idUsuario } }));
  }

  /** Deletes the cart belonging to the token's user. Stock remains reduced. */
  concluirCompra(token: string) {
    return tipada<RespostaComMensagem>(
      this.request.delete('/carrinhos/concluir-compra', {
        headers: cabecalhoDeAutorizacao(token),
      }),
    );
  }

  /** Deletes the cart belonging to the token's user and returns products to stock. */
  cancelarCompra(token: string) {
    return tipada<RespostaComMensagem>(
      this.request.delete('/carrinhos/cancelar-compra', {
        headers: cabecalhoDeAutorizacao(token),
      }),
    );
  }
}

export class ServeRest {
  readonly usuarios: UsuariosApi;
  readonly login: LoginApi;
  readonly produtos: ProdutosApi;
  readonly carrinhos: CarrinhosApi;

  constructor(request: APIRequestContext) {
    this.usuarios = new UsuariosApi(request);
    this.login = new LoginApi(request);
    this.produtos = new ProdutosApi(request);
    this.carrinhos = new CarrinhosApi(request);
  }
}
