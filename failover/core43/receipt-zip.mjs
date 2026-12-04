// Decode only the expected single JSON member, entirely in memory.
export const MAX_ZIP_BYTES=65536, MAX_JSON_BYTES=8192;
export async function boundedBytes(stream,limit){
 if(!stream)throw Error('missing_body');
 const reader=stream.getReader();const chunks=[];let total=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;if(total>limit){await reader.cancel();throw Error('size_limit');}chunks.push(value);
  }
 }finally{reader.releaseLock();}
 const result=new Uint8Array(total);let offset=0;
 for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.byteLength;}
 return result;
}
const decoder=new TextDecoder('utf-8',{fatal:true});
export async function decodeReceiptZip(bytes,kind='dispatch'){
 if(!['dispatch','regular'].includes(kind))throw Error('invalid_kind');
 const name='core43-'+kind+'-receipt.json';
 if(!(bytes instanceof Uint8Array)||bytes.length>MAX_ZIP_BYTES||bytes.length<22)throw Error('invalid_zip');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true);
 const end=bytes.length-22;
 if(u32(end)!==0x06054b50||u16(end+4)!==0||u16(end+6)!==0||u16(end+8)!==1||u16(end+10)!==1||u16(end+20)!==0)throw Error('invalid_directory');
 const c=u32(end+16),size=u32(end+12);
 if(c+size!==end||c<30||size<46||u32(c)!==0x02014b50)throw Error('invalid_directory');
 const flags=u16(c+8),method=u16(c+10),compressed=u32(c+20),plain=u32(c+24),n=u16(c+28),extra=u16(c+30),comment=u16(c+32);
 if((flags&~0x080e)!==0||![0,8].includes(method)||plain===0||plain>MAX_JSON_BYTES||compressed>MAX_ZIP_BYTES||u16(c+34)!==0||u32(c+42)!==0||46+n+extra+comment!==size)throw Error('invalid_member');
 if(decoder.decode(bytes.subarray(c+46,c+46+n))!==name)throw Error('invalid_member_name');
 if(u32(0)!==0x04034b50||u16(6)!==flags||u16(8)!==method||u16(26)!==n||decoder.decode(bytes.subarray(30,30+n))!==name)throw Error('invalid_local_header');
 const start=30+n+u16(28),stop=start+compressed;
 if(stop>c||start>c)throw Error('invalid_data_range');
 if(flags&8){
  const gap=c-stop,descriptor=gap===16?stop+4:stop;
  if(![12,16].includes(gap)||(gap===16&&u32(stop)!==0x08074b50)||u32(descriptor)!==u32(c+16)||u32(descriptor+4)!==compressed||u32(descriptor+8)!==plain)throw Error('invalid_descriptor');
 }else if(stop!==c||u32(14)!==u32(c+16)||u32(18)!==compressed||u32(22)!==plain)throw Error('invalid_local_sizes');
 const packed=bytes.subarray(start,stop);
 const unpacked=method===0?packed:await boundedBytes(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')),MAX_JSON_BYTES);
 if(unpacked.length!==plain)throw Error('invalid_unpacked_size');
 let crc=0xffffffff;
 for(const b of unpacked){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 if(((crc^0xffffffff)>>>0)!==u32(c+16))throw Error('invalid_crc');
 return JSON.parse(decoder.decode(unpacked));
}
