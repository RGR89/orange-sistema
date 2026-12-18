/* ═══════════ Avisos (React) ═══════════
   Copia fiel de public/avisos.html (avisos-v2: los avisos salen por Slack). Qué hace la pantalla:
   - Conexión con Slack: token del bot (el servidor lo regresa enmascarado), Guardar, "Enviar mensaje de prueba"
     a un canal (avisosPrueba) y espera el resultado preguntando cada segundo, hasta 11 veces (avisosResultado).
   - Grupos: nombre, canal, activo/en pausa, editar, eliminar (con su ventana de confirmación) y las casillas de
     "Avisos que le llegan" (avisosMarcarTipo, se guarda al marcar).
   - Últimos envíos (40): cuándo, aviso, grupo, resultado y "Reintentar" en los fallidos (avisosReintentar).
   - Sin acceso: si el usuario no tiene accesos.avisos (o, si no existe, accesos.personal) ve la tarjeta
     "Solo el administrador maneja los avisos."
   Producción NO tiene avisos por correo, reglas ni horarios por destinatario: no se inventaron.
   Las llamadas al servidor son EXACTAMENTE las de producción: getSesion, avisosEstado, avisosGuardarConexion,
   avisosPrueba, avisosResultado, avisosGuardarGrupo, avisosActivarGrupo, avisosEliminarGrupo,
   avisosMarcarTipo, avisosReintentar.
   Diferencias a propósito: sin botón de tema (lo maneja el menú de la SPA). Producción ya resolvía las
   confirmaciones con su propia ventana dentro de la página (modalFondo) y los avisos con un recuadro flotante:
   se dejan igual. El nombre del grupo entra en MAYÚSCULAS (gas-shim); token y canal no (data-minusculas). */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getToken, setToken } from '../api';
import './Avisos.css';
import { BotonMenu } from '../shell';
import { useCapa } from '../navegacion';   /* ux-navegacion-v1 */

const emsg = (e) => ((e && e.message) ? e.message : String(e || 'Error'));
function up(e) {
  const t = e.target, v = t.value, u = v.toUpperCase();
  if (u !== v) { const s = t.selectionStart, en = t.selectionEnd; t.value = u; try { t.setSelectionRange(s, en); } catch { /* sin selección */ } }
  return u;
}

export default function Avisos() {
  const TOKEN = getToken();
  const [E, setE] = useState(null);
  const [capa, setCapaTxt] = useState('Cargando avisos…');
  const [expirada, setExpirada] = useState(false);
  const [sinAcceso, setSinAcceso] = useState(false);
  const [tok, setTok] = useState('');
  /* modal: null | { tipo:'prueba'|'nuevo'|'editar'|'eliminar', id, nom, can, res:{k,t}, enviando } */
  const [modal, setModal] = useState(null);
  const [aviso, setAviso] = useState(null);   /* { t, k } */
  const avT = useRef(null), vivo = useRef(true), nomRef = useRef(null);

  useEffect(() => { vivo.current = true; return () => { vivo.current = false; clearTimeout(avT.current); }; }, []);
  const capaOn = (on, t) => setCapaTxt(on ? (t || 'Cargando…') : '');
  const avisa = (t, k) => { setAviso({ t, k: k || 'ok' }); clearTimeout(avT.current); avT.current = setTimeout(() => setAviso(null), 6000); };
  const falla = (e) => { capaOn(false); avisa(emsg(e), 'mal'); };
  function llama(fn, args, ok, bad) { api(fn, ...args).then((r) => { if (vivo.current) ok(r); }, (e) => { if (vivo.current) (bad || falla)(e); }); }

  const cargar = useCallback(() => {
    capaOn(true, 'Cargando avisos…');
    llama('avisosEstado', [TOKEN], (r) => { capaOn(false); setE(r); setTok((r && r.conexion && r.conexion.token) || ''); });
  }, [TOKEN]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!TOKEN) { capaOn(false); setExpirada(true); return; }
    api('getSesion', TOKEN).then((res) => {
      if (!res || res.error || !res.usuario) { capaOn(false); setExpirada(true); return; }
      const u = res.usuario;
      if (!(u.accesos && (u.accesos.avisos !== undefined ? u.accesos.avisos : u.accesos.personal))) { capaOn(false); setSinAcceso(true); return; }
      cargar();
    }, () => { capaOn(false); setExpirada(true); });
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const cierraModal = () => setModal(null);
  useCapa('avm', !!modal, { nivel: 3, cerrar: cierraModal });
  const tipoModal = modal && modal.tipo;
  useEffect(() => { if (tipoModal === 'nuevo') setTimeout(() => { if (nomRef.current) nomRef.current.focus(); }, 50); }, [tipoModal]);

  const nombreTipo = (k) => { if (k === 'prueba') return 'Mensaje de prueba'; const t = ((E && E.tipos) || []).filter((x) => x.k === k)[0]; return t ? t.n : k; };
  function pillEnvio(e) {
    const m = { 'Enviado': ['ok', 'Enviado a ' + (e.canal || '')], 'Parcial': ['ojo', 'Parcial'], 'Falló': ['mal', 'Falló'], 'Pendiente': ['info', 'Enviando…'], 'Sin configurar': ['gris', 'Sin configurar'] }[e.estado] || ['gris', e.estado];
    return <span className={'pill ' + m[0]}>{m[1]}</span>;
  }

  function guardaConexion() {
    capaOn(true, 'Guardando…');
    llama('avisosGuardarConexion', [TOKEN, { token: tok }], () => { avisa('Conexión guardada.', 'ok'); cargar(); });
  }
  const pruebaModal = () => setModal({ tipo: 'prueba', can: '', res: null, enviando: false });
  function mandaPrueba() {
    const t = modal.can;
    setModal((m) => ({ ...m, enviando: true, res: { k: 'ojo', t: 'Enviando…' } }));
    llama('avisosPrueba', [TOKEN, t], (r) => sondea(r.id, 0),
      (e) => setModal((m) => (m ? { ...m, enviando: false, res: { k: 'mal', t: emsg(e) } } : m)));
  }
  function sondea(id, n) {
    setTimeout(() => {
      if (!vivo.current) return;
      llama('avisosResultado', [TOKEN, id], (r) => {
        if (r.estado === 'Enviado') { setModal((m) => (m ? { ...m, enviando: false, res: { k: 'ok', t: 'Enviado. Revisa el canal en Slack.' } } : m)); cargar(); }
        else if (r.estado === 'Falló' || r.estado === 'Parcial') { setModal((m) => (m ? { ...m, enviando: false, res: { k: 'mal', t: 'No se pudo enviar: ' + (r.error || 'error desconocido') } } : m)); cargar(); }
        else if (n < 10) sondea(id, n + 1);
        else setModal((m) => (m ? { ...m, enviando: false, res: { k: 'ojo', t: 'Slack no ha respondido todavía. Revisa “Últimos envíos” en un momento.' } } : m));
      }, (e) => setModal((m) => (m ? { ...m, res: { k: 'mal', t: emsg(e) } } : m)));
    }, 1000);
  }
  const nuevoGrupo = () => setModal({ tipo: 'nuevo', nom: '', can: '' });
  function creaGrupo() { const n = modal.nom, c = modal.can; cierraModal(); capaOn(true, 'Guardando…'); llama('avisosGuardarGrupo', [TOKEN, { nombre: n, canal: c }], () => cargar()); }
  function editaGrupo(id) { const g = E.grupos.filter((x) => x.id === id)[0]; setModal({ tipo: 'editar', id, nom: g.nombre, can: g.canal ? '#' + g.canal : '' }); }
  function guardaGrupo(id) { const n = modal.nom, c = modal.can; cierraModal(); capaOn(true, 'Guardando…'); llama('avisosGuardarGrupo', [TOKEN, { id, nombre: n, canal: c }], () => cargar()); }
  function activa(id, v) { capaOn(true, 'Guardando…'); llama('avisosActivarGrupo', [TOKEN, id, !!v], () => cargar()); }
  function eliminaGrupo(id) { const g = E.grupos.filter((x) => x.id === id)[0]; setModal({ tipo: 'eliminar', id, nom: g.nombre }); }
  function confirmaElimina(id) { cierraModal(); capaOn(true, 'Eliminando…'); llama('avisosEliminarGrupo', [TOKEN, id], () => cargar()); }
  /* La casilla cambia al momento (en producción el navegador la marca solo); si el servidor falla, avisa y recarga. */
  function marca(idG, tipo, on) {
    const pon = (g) => { const t = g.tipos.slice(), i = t.indexOf(tipo); if (on && i < 0) t.push(tipo); if (!on && i >= 0) t.splice(i, 1); return { ...g, tipos: t }; };
    setE((x) => ({ ...x, grupos: x.grupos.map((g) => (g.id === idG ? pon(g) : g)) }));
    llama('avisosMarcarTipo', [TOKEN, idG, tipo, !!on], () => {}, (e) => { avisa(emsg(e), 'mal'); cargar(); });
  }
  function reintenta(id) { capaOn(true, 'Reintentando…'); llama('avisosReintentar', [TOKEN, id], () => { setTimeout(() => { if (vivo.current) cargar(); }, 2500); }); }

  function contenido() {
    if (sinAcceso) return <div className="tarjeta"><div className="vacio"><b>Sin acceso</b>Solo el administrador maneja los avisos.</div></div>;
    if (!E) return null;
    const c = E.conexion;
    return (<>
      <div className="tarjeta"><h3 className="tituloTarj" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>Conexión con Slack{' '}
        <span className={'pill ' + (c.listo ? 'ok' : 'ojo')}>{c.listo ? 'Conectado' : 'Sin configurar'}</span></h3>
        <div className="editRow"><label>Token del bot</label><input type="text" id="cTok" data-minusculas value={tok} onChange={(e) => setTok(e.target.value)} placeholder="xoxb-…" style={{ flex: 1, minWidth: 220 }} autoComplete="off" /></div>
        <div className="editRow"><label></label><button type="button" className="btn pri" onClick={guardaConexion}>Guardar</button>
          <button type="button" className="btn sec" onClick={pruebaModal} disabled={!c.listo}>Enviar mensaje de prueba</button>
          <span style={{ fontSize: 12, color: 'var(--texto-2)' }}>El token solo lo ve el administrador y no se muestra completo.</span></div>
        <div className="avPlan"><b>Cómo conseguir el token (una sola vez)</b><br />1. Entra a <b>api.slack.com/apps</b> › Create New App › From scratch; ponle nombre “Avisos Orange” y elige tu espacio de trabajo.<br />2. En <b>OAuth &amp; Permissions</b> › Bot Token Scopes agrega <b>chat:write</b> y <b>chat:write.public</b>.<br />3. Toca <b>Install to Workspace</b> y copia el <b>Bot User OAuth Token</b> (empieza con xoxb-).<br />4. En canales privados invita al bot con <code style={{ display: 'inline', padding: '1px 6px' }}>/invite @Avisos Orange</code>.</div>
      </div>

      {E.grupos.map((g) => (
        <div className="tarjeta" style={{ marginTop: 14 }} key={g.id}>
          <h3 className="tituloTarj" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>{g.nombre}{' '}
            <span className={'pill ' + (g.activo ? 'ok' : 'gris')}>{g.activo ? 'Activo' : 'En pausa'}</span><span style={{ flex: 1 }}></span>
            <button type="button" className="btnMini" onClick={() => editaGrupo(g.id)}>✏️ Editar</button>
            <button type="button" className="btnMini" onClick={() => activa(g.id, g.activo ? 0 : 1)}>{g.activo ? '⏸ Pausar' : '▶ Activar'}</button>
            <button type="button" className="btnMini" onClick={() => eliminaGrupo(g.id)}>🗑️</button></h3>
          <div className="avTit">Canal de Slack</div>
          <div className="avChips">{g.canal ? <span className="avChip"><b>#{g.canal}</b></span> : <span className="pill ojo">Sin canal: toca Editar</span>}</div>
          <div className="avTit">Avisos que le llegan</div>
          <div className="avTipos">{E.tipos.map((t) => (
            <label key={t.k}><input type="checkbox" checked={g.tipos.indexOf(t.k) >= 0} onChange={(e) => marca(g.id, t.k, e.target.checked)} /> {t.n}</label>))}</div>
        </div>))}
      {!E.grupos.length && <div className="tarjeta" style={{ marginTop: 14 }}><div className="vacio"><b>Aún no hay grupos</b>Toca “Nuevo grupo”, escribe el canal de Slack y marca qué avisos recibe.</div></div>}

      <div className="tarjeta" style={{ marginTop: 14 }}><h3 className="tituloTarj">Últimos envíos</h3>
        {!E.envios.length ? <div className="vacio" style={{ padding: 14 }}>Todavía no se ha enviado ningún aviso.</div>
          : <div className="tablaWrap"><table><thead><tr><th>Cuándo</th><th>Aviso</th><th>Grupo</th><th>Resultado</th></tr></thead><tbody>
            {E.envios.map((e) => (
              <tr key={e.id}><td style={{ whiteSpace: 'nowrap' }}>{String(e.fecha).replace('T', ' ')}</td>
                <td><b>{nombreTipo(e.tipo)}</b><div className="pzSub">{e.texto}</div>
                  {e.errores.map((x, i) => <div className="avErr" key={i}>{x.nombre}: {x.error}</div>)}</td>
                <td>{e.grupo}</td>
                <td>{pillEnvio(e)}
                  {(e.estado === 'Falló' || e.estado === 'Parcial' || e.estado === 'Sin configurar') && <>{' '}<button type="button" className="btnMini" onClick={() => reintenta(e.id)}>Reintentar</button></>}</td></tr>))}
          </tbody></table></div>}
      </div>
    </>);
  }

  function cajaModal() {
    const m = modal;
    if (m.tipo === 'prueba') {
      return (<><h3>Mensaje de prueba</h3><p>Se manda un aviso de prueba a este canal de Slack para comprobar que la conexión funciona.</p>
        <label className="l">Canal</label><input type="text" id="pCan" data-minusculas placeholder="#avisos" value={m.can} onChange={(e) => { const v = e.target.value; setModal((x) => ({ ...x, can: v })); }} />
        <div id="pRes">{m.res && <div className={'admAviso ' + m.res.k}>{m.res.t}</div>}</div>
        <div className="fila"><button type="button" className="btn sec" onClick={cierraModal}>Cerrar</button>
          <button type="button" className="btn pri" id="pOk" disabled={m.enviando} onClick={mandaPrueba}>Enviar prueba</button></div></>);
    }
    if (m.tipo === 'nuevo' || m.tipo === 'editar') {
      const nuevo = m.tipo === 'nuevo';
      return (<><h3>{nuevo ? 'Nuevo grupo de avisos' : 'Editar grupo'}</h3>
        <label className="l">Nombre del grupo</label><input type="text" id="gNom" ref={nomRef} placeholder={nuevo ? 'Ej. Administración' : undefined} value={m.nom} onChange={(e) => { const v = up(e); setModal((x) => ({ ...x, nom: v })); }} />
        <label className="l">Canal de Slack</label><input type="text" id="gCan" data-minusculas placeholder="#administracion" value={m.can} onChange={(e) => { const v = e.target.value; setModal((x) => ({ ...x, can: v })); }} />
        <div className="fila"><button type="button" className="btn sec" onClick={cierraModal}>Cancelar</button>
          {nuevo ? <button type="button" className="btn pri" onClick={creaGrupo}>Crear grupo</button>
            : <button type="button" className="btn pri" onClick={() => guardaGrupo(m.id)}>Guardar</button>}</div></>);
    }
    return (<><h3>Eliminar el grupo {m.nom}</h3><p>Se borran sus personas y avisos. Los envíos ya hechos se quedan en el historial.</p>
      <div className="fila"><button type="button" className="btn sec" onClick={cierraModal}>Cancelar</button>
        <button type="button" className="btn peli" onClick={() => confirmaElimina(m.id)}>Sí, eliminar</button></div></>);
  }

  const bajada = E ? 'Slack · ' + E.grupos.length + ' grupo' + (E.grupos.length === 1 ? '' : 's') + ' · ' + E.tipos.length + ' tipos de aviso' : 'Cargando…';

  return (
    <div className="avis">
      <div className="principal">
        <header className="cabecera">
          <BotonMenu />
          <div><div className="titulo">Avisos</div><div className="bajada" id="bajada">{bajada}</div></div>
          <div className="acciones">
            <button type="button" className="btn sec" onClick={cargar}>↻<span className="rotulo"> Actualizar</span></button>
            <button type="button" className="btn pri" onClick={nuevoGrupo}>＋<span className="rotulo"> Nuevo grupo</span></button>
          </div>
        </header>
        <main className="lienzo"><div id="cont">{contenido()}</div></main>
      </div>

      {modal && (/* clic fuera de la caja la cierra (mousedown, como en producción) */
        <div className="modalFondo" id="modal" onMouseDown={(e) => { if (e.target === e.currentTarget) cierraModal(); }}>
          <div className="modalCaja" id="modalCaja">{cajaModal()}</div>
        </div>)}

      {aviso && (
        <div id="avisoFlot" style={{ position: 'fixed', left: '50%', bottom: 22, transform: 'translateX(-50%)', zIndex: 120, maxWidth: '92vw' }}>
          <div className={'admAviso ' + aviso.k} style={{ boxShadow: 'var(--s3)', border: '1px solid var(--linea)', backgroundColor: 'var(--sup)' }}>{aviso.t}</div>
        </div>)}

      {(capa || expirada) && (
        <div className="capa">
          {expirada ? <>
            <p style={{ fontWeight: 800, color: 'var(--texto)' }}>Tu sesión terminó</p>
            <p>Inicia sesión de nuevo para continuar.</p>
            <button type="button" className="btn pri" onClick={() => { setToken(''); window.location.href = '/app/'; }}>Iniciar sesión</button>
          </> : <><div className="giro" /><p>{capa}</p></>}
        </div>)}
    </div>
  );
}
