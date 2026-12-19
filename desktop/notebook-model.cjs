// The same closed document grammar is used for backups, downloads and direct API writes.
const {record,key,check,Invalid,spacesValid,validateNote,validImage}=require('./notebook-store.cjs');
function validateBook(doc){
  check(record(doc)&&doc.schema===1&&Object.keys(doc).length===5,'记事本版本或字段无效');
  const {spaces,notes,images,imports}=doc;
  spacesValid(spaces);
  check(Array.isArray(notes)&&Array.isArray(images)&&Array.isArray(imports),'记事本列表无效');
  check(imports.every(key)&&new Set(imports).size===imports.length,'迁移记录无效');
  const ids=new Set(),refs=new Set(),assets=new Set();
  for(const [i,note] of notes.entries()){
    try{
      check(record(note)&&key(note.id)&&!ids.has(note.id),'笔记编号无效或重复');
      ids.add(note.id);
      for(const id of validateNote({...note,id:1},spaces))refs.add(id);
    }catch(e){
      if(e instanceof Invalid)throw new Invalid('第 '+(i+1)+' 条笔记 · '+e.message);
      throw e;
    }
  }
  for(const [i,image] of images.entries()){
    check(record(image)&&Object.keys(image).length===2&&key(image.id)&&!assets.has(image.id)
      &&refs.has(image.id)&&validImage(image.data),'第 '+(i+1)+' 张图片格式或引用无效');
    assets.add(image.id);
  }
  check(refs.size===assets.size,'记事本缺少引用的图片');
  try{JSON.stringify(doc);}catch{throw new Invalid('记事本数据结构无效');}
  return doc;
}
module.exports={validateBook,Invalid};
