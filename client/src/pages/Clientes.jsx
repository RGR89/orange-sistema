/* Clientes (React): copia fiel de public/clientes.html. Las tres pantallas de catálogos salen del mismo molde
   (Catalogo.jsx, como armar-catalogos.py en producción); aquí solo va su CFG, copiado tal cual de producción. */
import Catalogo from './Catalogo';

const CFG = {
  "titulo": "Clientes",
  "singular": "cliente",
  "articulo": "el",
  "coleccion": "clientes",
  "buscar": "Buscar por nombre, contacto, teléfono o correo…",
  "nuevo": "Nuevo cliente",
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
        "Residencial",
        "Comercial",
        "Industrial",
        "Gobierno",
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
      "et": "Dirección principal"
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
  "direcciones": true,
  "ruta": "clientes"
};

export default function Clientes() {
  return <Catalogo CFG={CFG} />;
}
