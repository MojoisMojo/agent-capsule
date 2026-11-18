type Schema=Record<string,any>;

/** Check each returned call against the exact schema advertised in that request. */
export function schemaErrors(value:unknown,schema:Schema,path='$',root=schema):string[]{
  if(schema.$ref){
    if(!schema.$ref.startsWith('#/'))return [`${path} has an unsupported external schema reference`];
    const target=schema.$ref.slice(2).split('/').reduce((object:any,key:string)=>object?.[key.replaceAll('~1','/').replaceAll('~0','~')],root);
    return target?schemaErrors(value,target,path,root):[`${path} schema reference is unresolved`];
  }
  if(schema.anyOf&&!schema.anyOf.some((branch:Schema)=>schemaErrors(value,branch,path,root).length===0))return [`${path} does not match any allowed shape`];
  if(schema.oneOf&&schema.oneOf.filter((branch:Schema)=>schemaErrors(value,branch,path,root).length===0).length!==1)return [`${path} does not match exactly one allowed shape`];
  const errors:string[]=[];
  for(const branch of schema.allOf??[])errors.push(...schemaErrors(value,branch,path,root));
  if(schema.enum&&!schema.enum.some((item:unknown)=>JSON.stringify(item)===JSON.stringify(value)))errors.push(`${path} is outside its enum`);
  if('const'in schema&&JSON.stringify(schema.const)!==JSON.stringify(value))errors.push(`${path} differs from its constant`);
  const kind=Array.isArray(value)?'array':value===null?'null':typeof value;
  const types=Array.isArray(schema.type)?schema.type:schema.type?[schema.type]:[];
  if(types.length&&!types.some((type:string)=>type===kind||type==='integer'&&typeof value==='number'&&Number.isInteger(value)))return [...errors,`${path} has type ${kind}, expected ${types.join('|')}`];
  if(typeof value==='number'){
    if(!Number.isFinite(value))errors.push(`${path} is not finite`);
    if(schema.minimum!==undefined&&value<schema.minimum)errors.push(`${path} is below minimum`);
    if(schema.maximum!==undefined&&value>schema.maximum)errors.push(`${path} is above maximum`);
  }
  if(typeof value==='string'){
    if(schema.minLength!==undefined&&value.length<schema.minLength)errors.push(`${path} is too short`);
    if(schema.maxLength!==undefined&&value.length>schema.maxLength)errors.push(`${path} is too long`);
    if(schema.pattern&&!new RegExp(schema.pattern).test(value))errors.push(`${path} does not match its pattern`);
  }
  if(Array.isArray(value)){
    if(schema.minItems!==undefined&&value.length<schema.minItems)errors.push(`${path} has too few items`);
    if(schema.maxItems!==undefined&&value.length>schema.maxItems)errors.push(`${path} has too many items`);
    if(schema.items)value.forEach((item,index)=>errors.push(...schemaErrors(item,schema.items,`${path}[${index}]`,root)));
  }else if(value!==null&&typeof value==='object'){
    const object=value as Record<string,unknown>;
    for(const key of schema.required??[])if(!Object.hasOwn(object,key))errors.push(`${path}.${key} is required`);
    for(const [key,item]of Object.entries(object)){
      const child=schema.properties?.[key];
      if(child)errors.push(...schemaErrors(item,child,`${path}.${key}`,root));
      else if(schema.additionalProperties===false)errors.push(`${path}.${key} is not advertised`);
      else if(typeof schema.additionalProperties==='object')errors.push(...schemaErrors(item,schema.additionalProperties,`${path}.${key}`,root));
    }
  }
  return errors;
}

export function validateCall(body:any,call:{id:string;function:{name:string;arguments:string}}){
  const name=call.function.name;
  const definition=body.tools?.map((entry:any)=>entry.function??entry).find((entry:any)=>entry.name===name);
  let args:unknown;
  const errors:string[]=[];
  try{args=JSON.parse(call.function.arguments);}catch{errors.push('Arguments are malformed JSON');}
  if(!definition)errors.push(`Unknown target tool ${name}`);
  else if(!errors.length)errors.push(...schemaErrors(args,definition.parameters));
  return {id:call.id,name,args,schemaValid:errors.length===0,errors};
}
