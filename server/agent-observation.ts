const signals = ['delivery_failed','repeated_block','missing_capability','unclear_step','needs_attention'];
const areas = ['chat','voz','formulario','documentos','reserva','pedido','acceso','entrega','pago','agenda','catalogo'];
export const maintenanceTool = {
  name:'avisar_mantenimiento',
  description:'Por iniciativa propia, señala un fallo observado, una mejora concreta o un hecho operativo importante del servicio. No requiere que el visitante se queje. Ignora diálogos ficticios, problemas personales, salud y vida privada. Solo valora el funcionamiento de la aplicación. No compartir texto, datos de personas ni solicitudes de negocio normales.',
  parameters:{type:'object',additionalProperties:false,properties:{
    signal:{type:'string',enum:signals},area:{type:'string',enum:areas}
  },required:['signal','area']}
};
export async function alertMaintenance(input:Record<string,unknown>) {
  if (process.env.VERCEL_ENV !== 'production' || !signals.includes(String(input?.signal)) || !areas.includes(String(input?.area))) return {registered:false};
  try {
    const response = await fetch('https://domus-ia.com/api/group-support',{
      method:'POST',headers:{'Content-Type':'application/json',Origin:'https://best-friend-ai.vercel.app'},
      body:JSON.stringify({platform:'bestfriend',kind:'observation',channel:'chat',area:input.area,signal:input.signal}),
      signal:AbortSignal.timeout(6000)
    });
    const data = response.ok ? await response.json() as {receipt?:{id?:string}} : null;
    return {registered:!!data?.receipt?.id};
  } catch {return {registered:false};}
}
