/* Personal (React): copia fiel de public/personal.html. Las tres pantallas de catálogos salen del mismo molde
   (Catalogo.jsx, como armar-catalogos.py en producción); aquí solo va su CFG, copiado tal cual de producción. */
import Catalogo from './Catalogo';

const CFG = {
  "titulo": "Personal",
  "singular": "persona",
  "articulo": "la",
  "coleccion": "personal",
  "buscar": "Buscar por nombre, usuario, rol o teléfono…",
  "nuevo": "Nueva persona",
  "campos": [
    {
      "k": "nombre",
      "et": "Nombre",
      "req": true
    },
    {
      "k": "rol",
      "et": "Puesto",
      "opciones": [
        "Técnico",
        "Administrativo",
        "Almacén",
        "Dirección",
        "Monitor"
      ],
      "par": true
    },
    {
      "k": "usuario",
      "et": "Usuario",
      "par": true
    },
    {
      "k": "telefono",
      "et": "Teléfono",
      "tipo": "tel",
      "par": true
    },
    {
      "k": "perfil",
      "et": "Perfil de permisos",
      "opciones": [],
      "par": true,
      "soloAlta": true,
      "def": "Técnico"
    },
    {
      "k": "contrasena",
      "et": "Contraseña",
      "tipo": "password",
      "pista": "En alta es obligatoria. Al editar, déjala vacía para no cambiarla."
    }
  ],
  "columnas": [
    {
      "et": "Nombre",
      "clave": "nombre",
      "principal": true
    },
    {
      "et": "Puesto",
      "clave": "rol",
      "clase": "ocultaChico"
    },
    {
      "et": "Perfil",
      "clave": "perfil",
      "clase": "ocultaMini"
    },
    {
      "et": "Usuario",
      "clave": "usuario"
    }
  ],
  "direcciones": false,
  "ruta": "personal"
};

export default function Personal() {
  return <Catalogo CFG={CFG} />;
}
