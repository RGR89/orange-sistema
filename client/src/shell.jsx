/* Piezas de la concha (menú lateral) que cada pantalla pone en su propia cabecera, igual que producción:
   - <BotonMenu/>: el ☰ que abre el menú como cajón en celular (primer elemento de .cabecera; en computadora no se ve).
   - <BotonTema/>: el 🌙 / ☀️ que cambia entre claro y oscuro (primer botón de .acciones).
   Los estilos de .hamb están en Shell.css; el botón de tema usa las clases .btn de la pantalla. */
import { createContext, useContext } from 'react';

export const ShellCtx = createContext({ abrirMenu: () => {}, tema: 'claro', cambiaTema: () => {} });

export function BotonMenu() {
  const { abrirMenu } = useContext(ShellCtx);
  return <button type="button" className="hamb" onClick={abrirMenu} aria-label="Menú">☰</button>;
}

export function BotonTema({ className = 'btn sec', icono }) {
  const { tema, cambiaTema } = useContext(ShellCtx);
  const oscuro = tema === 'oscuro';
  return (
    <button type="button" className={className} onClick={cambiaTema} title={oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}>
      {icono ? icono(oscuro) : (oscuro ? '☀️' : '🌙')}
    </button>
  );
}
