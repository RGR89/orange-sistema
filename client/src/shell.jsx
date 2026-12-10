/* Pieza de la concha (menú lateral) que cada pantalla pone en su propia cabecera, igual que producción:
   - <BotonMenu/>: el ☰ que abre el menú como cajón en celular (primer elemento de .cabecera; en computadora no se ve).
   El botón de tema (🌙 / ☀️) vive SOLO en el menú lateral (App.jsx, pie del menú); el único otro es el del
   Calendario en modo Monitor, que va sin menú. Los estilos de .hamb están en Shell.css. */
import { createContext, useContext } from 'react';

export const ShellCtx = createContext({ abrirMenu: () => {} });

export function BotonMenu() {
  const { abrirMenu } = useContext(ShellCtx);
  return <button type="button" className="hamb" onClick={abrirMenu} aria-label="Menú">☰</button>;
}
