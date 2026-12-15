/* proyecto-excluir-tablero-v1: badge discreto para proyectos con excluir_tablero = 1.
   Solo informa: el proyecto funciona igual en todos los módulos; lo único que cambia es que el Tablero
   principal no lo suma (a menos que se prenda "Incluir históricos"). */
import './Historico.css';

export default function BadgeHistorico({ sola, className }) {
  return (
    <span className={'pillHist' + (sola ? ' sola' : '') + (className ? ' ' + className : '')}
      title="Proyecto histórico: no se suma en los KPIs, gráficas ni conteos del Tablero">Histórico / Fuera de tablero</span>
  );
}
