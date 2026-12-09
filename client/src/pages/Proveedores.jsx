/* Proveedores (React): copia fiel de public/proveedores.html. Las tres pantallas de catálogos salen del mismo molde
   (Catalogo.jsx, como armar-catalogos.py en producción); aquí solo va su CFG, copiado tal cual de producción. */
import Catalogo from './Catalogo';

const CFG = {
  "titulo": "Proveedores",
  "singular": "proveedor",
  "articulo": "el",
  "coleccion": "proveedores",
  "buscar": "Buscar por nombre, contacto, teléfono o correo…",
  "nuevo": "Nuevo proveedor",
  "campos": [
    {
      "k": "nombre",
      "et": "Nombre",
      "req": true
    },
    {
      "k": "tipo",
      "et": "Tipo",
      "opciones": [
        "Distribuidor",
        "Fabricante",
        "Servicios",
        "Ferretería",
        "Otro"
      ]
    },
    {
      "k": "contacto",
      "et": "Contacto"
    },
    {
      "k": "telefono",
      "et": "Teléfono",
      "tipo": "tel",
      "par": true
    },
    {
      "k": "correo",
      "et": "Correo",
      "tipo": "email",
      "par": true
    },
    {
      "k": "direccion",
      "et": "Dirección"
    },
    {
      "k": "notas",
      "et": "Notas",
      "largo": true
    }
  ],
  "columnas": [
    {
      "et": "Nombre",
      "clave": "nombre",
      "principal": true
    },
    {
      "et": "Tipo",
      "clave": "tipo",
      "clase": "ocultaChico"
    },
    {
      "et": "Contacto",
      "clave": "contacto",
      "clase": "ocultaMini"
    },
    {
      "et": "Teléfono",
      "clave": "telefono"
    }
  ],
  "direcciones": false,
  "ruta": "proveedores"
};

export default function Proveedores() {
  return <Catalogo CFG={CFG} />;
}
