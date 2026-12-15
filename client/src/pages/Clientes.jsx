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
    },
    /* facturacion-f1: datos fiscales del receptor (CFDI 4.0). Opcionales: se pueden capturar después. */
    {
      "k": "razon_social",
      "et": "Razón social",
      "fiscal": true,
      "seccion": "Datos fiscales (CFDI 4.0)",
      "pista": "Tal como aparece en la Constancia de Situación Fiscal, sin «S.A. de C.V.» ni otro régimen societario."
    },
    {
      "k": "rfc",
      "et": "RFC",
      "fiscal": true,
      "par": true,
      "max": 13
    },
    {
      "k": "cp_fiscal",
      "et": "Código postal fiscal",
      "fiscal": true,
      "par": true,
      "max": 5,
      "numerico": true
    },
    {
      "k": "regimen_fiscal",
      "et": "Régimen fiscal",
      "fiscal": true,
      "catalogo": "regimenes"
    },
    {
      "k": "uso_cfdi",
      "et": "Uso de CFDI",
      "fiscal": true,
      "catalogo": "usos",
      "def": "G03"
    },
    {
      "k": "correo_facturacion",
      "et": "Correo de facturación",
      "tipo": "email",
      "fiscal": true,
      "pista": "A dónde se mandarán el PDF y el XML de sus facturas."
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
