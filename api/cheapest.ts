import { ServiceError, searchCheapestListings } from '../src/server/radarService.js';
export default async function handler(req:any,res:any){
  if(req.method!=='POST'){res.status(405).json({error:'Método não permitido.'});return;}
  try{
    const query=typeof req.body?.query==='string'?req.body.query:'';
    const storeUrl=typeof req.body?.storeUrl==='string'?req.body.storeUrl.slice(0,500):undefined;
    res.json(await searchCheapestListings({query,storeUrl}));
  }catch(err){
    if(err instanceof ServiceError){res.status(err.statusCode).json({error:err.message});return;}
    console.error(err);res.status(500).json({error:'Erro inesperado ao comparar preços. Tente novamente.'});
  }
}
