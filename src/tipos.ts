// Data formats sent to and received from ServeRest.

export interface Usuario {
  nome: string;
  email: string;
  password: string;
  // The API expects this boolean value as a string.
  administrador: 'true' | 'false';
}

export interface Produto {
  nome: string;
  preco: number;
  descricao: string;
  quantidade: number;
}

/** A product already registered with the API-generated `_id`. */
export interface ProdutoCadastrado extends Produto {
  _id: string;
}

/** An item sent in the POST /carrinhos request body. */
export interface ItemDoCarrinho {
  idProduto: string;
  quantidade: number;
}

/** An item returned by GET /carrinhos; the API adds the unit price. */
interface ItemDoCarrinhoRetornado extends ItemDoCarrinho {
  precoUnitario: number;
}

export interface Carrinho {
  _id: string;
  idUsuario: string;
  produtos: ItemDoCarrinhoRetornado[];
  precoTotal: number;
  quantidadeTotal: number;
}

// ---------------------------------------------------------------------------
// API response bodies
// ---------------------------------------------------------------------------

/** A message-only response, used for deletions and errors (400, 401, 403). */
export interface RespostaComMensagem {
  message: string;
}

/** A successful user, product, or cart POST response. */
export interface RespostaDeCadastro extends RespostaComMensagem {
  _id: string;
}

export interface RespostaDeLogin extends RespostaComMensagem {
  /** A token in "Bearer <jwt>" format, ready for the Authorization header. */
  authorization: string;
}

export interface UsuarioCadastrado extends Usuario {
  _id: string;
}

export interface ListaDeUsuarios {
  quantidade: number;
  usuarios: UsuarioCadastrado[];
}

export interface ListaDeProdutos {
  quantidade: number;
  produtos: ProdutoCadastrado[];
}

export interface ListaDeCarrinhos {
  quantidade: number;
  carrinhos: Carrinho[];
}

/** The JWT payload returned by login. */
export interface ConteudoDoToken {
  email: string;
  password: string;
  /** Issued at (seconds since the Unix epoch). */
  iat: number;
  /** Expires at (seconds since the Unix epoch). */
  exp: number;
}
