/**
 * Configuração centralizada de identidade visual.
 *
 * Permite alternar temporariamente a logomarca para uma versão temática
 * (ex.: natalina) sem apagar ou sobrescrever os arquivos originais.
 *
 * Para restaurar a identidade visual original, basta alterar
 * `CHRISTMAS_MODE` para `false`. Nenhum arquivo de imagem precisa ser
 * removido — a troca é feita apenas nesta configuração.
 *
 * Período: temporada natalina temporária.
 */
import originalLogo from "../assets/logo-transparent.png";
import christmasLogo from "../assets/logo-transparent-natal.jpg";

/**
 * Ativa a identidade visual natalina temporária.
 * Altere para `false` para restaurar a logomarca original.
 */
export const CHRISTMAS_MODE = true;

/**
 * Logomarca principal usada em toda a aplicação (cabeçalhos, rodapés,
 * páginas internas, splash, login, etc.).
 */
export const appLogo = CHRISTMAS_MODE ? christmasLogo : originalLogo;

/**
 * Variante alternativa da logomarca (usada em hero sections e mockups).
 * No modo natalino, reutiliza a mesma marca natalina para manter
 * consistência visual.
 */
import originalLogoAlt from "../assets/logosemfundo.png";
export const appLogoAlt = CHRISTMAS_MODE ? christmasLogo : originalLogoAlt;
