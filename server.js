const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ADMIN_PIN = process.env.ADMIN_PIN || "2609";
const SESSION_SECRET = process.env.SESSION_SECRET || "change-this-secret-before-publishing";

const dataDir = path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, "shop-hare.sqlite"));
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, price INTEGER NOT NULL DEFAULT 0,
 kind TEXT NOT NULL DEFAULT 'fruit', active INTEGER NOT NULL DEFAULT 1, max_qty INTEGER NOT NULL DEFAULT 3
);
CREATE TABLE IF NOT EXISTS variants (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, extra INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS codes (
 id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, type TEXT NOT NULL,
 value INTEGER NOT NULL, usage_limit INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0,
 start_date TEXT, end_date TEXT, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT, lookup_code TEXT NOT NULL UNIQUE, official_code TEXT UNIQUE,
 player_name TEXT NOT NULL, note TEXT DEFAULT '', items_json TEXT NOT NULL, subtotal INTEGER NOT NULL,
 discount INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL, discount_code TEXT DEFAULT '',
 status TEXT NOT NULL DEFAULT 'processing', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 completed_at TEXT
);
CREATE TABLE IF NOT EXISTS complaints (
 id INTEGER PRIMARY KEY AUTOINCREMENT, order_code TEXT DEFAULT '', message TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);
const productCount = db.prepare("SELECT COUNT(*) n FROM products").get().n;
if (!productCount) {
  const insert = db.prepare("INSERT INTO products(name,price,kind,max_qty) VALUES(?,?,?,?)");
  const fruits = ["Cà rốt","Dâu tây","Việt quất","Xà lách","Rau chân vịt","Nấm","Bắp","Nho","Mãng cầu","Lê gai","Xương rồng","Xương rồng gai vàng","Táo","Bí","Dưa","Dừa","Xoài","Sung","Anh đào","Cúc vạn thọ","Phượng tím","Xương rồng cholla","Đu đủ","Táo đường","Khế","Sầu","Đậu"];
  for (const name of fruits) insert.run(name, 1000, "fruit", 3);
  insert.run("Sâm", 2000, "fruit", 3);
}
const variantCount = db.prepare("SELECT COUNT(*) n FROM variants").get().n;
if (!variantCount) {
  const ins = db.prepare("INSERT INTO variants(name,extra) VALUES(?,?)");
  for (const [n,p] of [["Ẩm ướt",1000],["Cát",1000],["Gió",1000],["Điện",1000],["Cực quang",2000],["Ánh trăng",2000],["Băng",2000],["Khô",2000],["Khí lạnh",2000],["Sương",2000]]) ins.run(n,p);
}

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "200kb" }));
app.use(session({
  secret: SESSION_SECRET, resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 1000*60*60*8 }
}));
app.use(express.static(path.join(__dirname, "public")));

const adminOnly = (req,res,next) => req.session.admin ? next() : res.status(401).json({error:"Cần đăng nhập chủ shop."});
const safeInt = (v, fallback=0) => Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : fallback;
const all = (sql, ...args) => db.prepare(sql).all(...args);
const one = (sql, ...args) => db.prepare(sql).get(...args);

app.get("/api/catalog", (req,res) => res.json({
 products: all("SELECT id,name,price,kind,max_qty FROM products WHERE active=1 ORDER BY id"),
 variants: all("SELECT id,name,extra FROM variants WHERE active=1 ORDER BY id")
}));
app.post("/api/admin/login", (req,res) => {
 if (String(req.body.pin || "") !== ADMIN_PIN) return res.status(403).json({error:"Mã chủ shop không đúng."});
 req.session.admin = true; res.json({ok:true});
});
app.post("/api/admin/logout", (req,res) => { req.session.destroy(()=>res.json({ok:true})); });
app.get("/api/admin/me", (req,res) => res.json({admin:!!req.session.admin}));

app.get("/api/admin/products", adminOnly, (req,res) => res.json(all("SELECT * FROM products ORDER BY id")));
app.post("/api/admin/products", adminOnly, (req,res) => {
 const name=String(req.body.name||"").trim(), price=safeInt(req.body.price,-1), max=safeInt(req.body.max_qty,3);
 if (!name || name.length>80 || price<0) return res.status(400).json({error:"Tên hoặc giá không hợp lệ."});
 const r=db.prepare("INSERT INTO products(name,price,kind,max_qty) VALUES(?,?,?,?)").run(name,price,req.body.kind==="package"?"package":"fruit",Math.max(1,Math.min(99,max)));
 res.json({id:r.lastInsertRowid});
});
app.patch("/api/admin/products/:id", adminOnly, (req,res) => {
 const p=one("SELECT * FROM products WHERE id=?",safeInt(req.params.id));
 if(!p) return res.status(404).json({error:"Không tìm thấy sản phẩm."});
 const name=String(req.body.name??p.name).trim(), price=safeInt(req.body.price,p.price), max=safeInt(req.body.max_qty,p.max_qty);
 db.prepare("UPDATE products SET name=?,price=?,max_qty=?,active=? WHERE id=?").run(name,price,Math.max(1,Math.min(99,max)),req.body.active===undefined?p.active:(req.body.active?1:0),p.id);
 res.json({ok:true});
});
app.delete("/api/admin/products/:id", adminOnly, (req,res) => { db.prepare("DELETE FROM products WHERE id=?").run(safeInt(req.params.id)); res.json({ok:true}); });

app.get("/api/admin/variants", adminOnly, (req,res) => res.json(all("SELECT * FROM variants ORDER BY id")));
app.post("/api/admin/variants", adminOnly, (req,res) => {
 const name=String(req.body.name||"").trim(), extra=safeInt(req.body.extra,-1);
 if(!name || extra<0) return res.status(400).json({error:"Dữ liệu biến thể không hợp lệ."});
 const r=db.prepare("INSERT INTO variants(name,extra) VALUES(?,?)").run(name,extra); res.json({id:r.lastInsertRowid});
});
app.patch("/api/admin/variants/:id", adminOnly, (req,res) => {
 const v=one("SELECT * FROM variants WHERE id=?",safeInt(req.params.id)); if(!v)return res.status(404).json({error:"Không tìm thấy."});
 db.prepare("UPDATE variants SET name=?,extra=?,active=? WHERE id=?").run(String(req.body.name??v.name),safeInt(req.body.extra,v.extra),req.body.active===undefined?v.active:(req.body.active?1:0),v.id); res.json({ok:true});
});
app.delete("/api/admin/variants/:id", adminOnly, (req,res) => {db.prepare("DELETE FROM variants WHERE id=?").run(safeInt(req.params.id));res.json({ok:true});});

app.get("/api/admin/codes", adminOnly, (req,res)=>res.json(all("SELECT * FROM codes ORDER BY id DESC")));
app.post("/api/admin/codes", adminOnly, (req,res)=>{
 const code=String(req.body.code||"").trim(), type=req.body.type==="fixed"?"fixed":"percent", value=safeInt(req.body.value,-1);
 if(!code || code.length>40 || value<0 || (type==="percent"&&value>100)) return res.status(400).json({error:"Mã giảm giá không hợp lệ."});
 try {
  const r=db.prepare("INSERT INTO codes(code,type,value,usage_limit,start_date,end_date,active) VALUES(?,?,?,?,?,?,?)")
   .run(code,type,value,safeInt(req.body.usage_limit),req.body.start_date||null,req.body.end_date||null,req.body.active===false?0:1);
  res.json({id:r.lastInsertRowid});
 } catch(e){res.status(409).json({error:"Mã này đã tồn tại."});}
});
app.patch("/api/admin/codes/:id", adminOnly, (req,res)=>{
 const c=one("SELECT * FROM codes WHERE id=?",safeInt(req.params.id));if(!c)return res.status(404).json({error:"Không tìm thấy mã."});
 db.prepare("UPDATE codes SET code=?,type=?,value=?,usage_limit=?,start_date=?,end_date=?,active=? WHERE id=?")
 .run(String(req.body.code??c.code),req.body.type??c.type,safeInt(req.body.value,c.value),safeInt(req.body.usage_limit,c.usage_limit),req.body.start_date??c.start_date,req.body.end_date??c.end_date,req.body.active===undefined?c.active:(req.body.active?1:0),c.id);
 res.json({ok:true});
});
app.delete("/api/admin/codes/:id",adminOnly,(req,res)=>{db.prepare("DELETE FROM codes WHERE id=?").run(safeInt(req.params.id));res.json({ok:true});});

app.post("/api/orders", (req,res)=>{
 const player=String(req.body.player_name||"").trim(), note=String(req.body.note||"").slice(0,500);
 const items=Array.isArray(req.body.items)?req.body.items:[];
 if(!player || player.length>60 || !items.length || items.length>7) return res.status(400).json({error:"Nhập tên nhân vật và chọn từ 1 đến 7 dòng sản phẩm."});
 let subtotal=0, normalized=[];
 for(const item of items){
  const p=one("SELECT * FROM products WHERE id=? AND active=1",safeInt(item.product_id));
  if(!p)return res.status(400).json({error:"Có sản phẩm không còn bán."});
  const qty=safeInt(item.qty);
  if(qty<1||qty>p.max_qty)return res.status(400).json({error:`Số lượng ${p.name} không hợp lệ.`});
  let variant=null, extra=0;
  if(item.variant_id){
   variant=one("SELECT * FROM variants WHERE id=? AND active=1",safeInt(item.variant_id));
   if(!variant)return res.status(400).json({error:"Biến thể không còn khả dụng."});
   extra=variant.extra;
  }
  const unit=p.price+extra; subtotal+=unit*qty;
  normalized.push({product_id:p.id,name:p.name,variant:variant?variant.name:"Thường",unit_price:unit,qty,line_total:unit*qty});
 }
 let discount=0, usedCode="";
 const codeText=String(req.body.code||"").trim();
 if(codeText){
  const c=one("SELECT * FROM codes WHERE lower(code)=lower(?) AND active=1",codeText);
  const today=new Date().toISOString().slice(0,10);
  if(!c)return res.status(400).json({error:"Mã giảm giá không hợp lệ hoặc đã tắt."});
  if(c.start_date&&today<c.start_date)return res.status(400).json({error:"Mã giảm giá chưa đến ngày sử dụng."});
  if(c.end_date&&today>c.end_date)return res.status(400).json({error:"Mã giảm giá đã hết hạn."});
  if(c.usage_limit>0&&c.used>=c.usage_limit)return res.status(400).json({error:"Mã giảm giá đã hết lượt."});
  discount=c.type==="percent"?Math.floor(subtotal*c.value/100):Math.min(subtotal,c.value); usedCode=c.code;
 }
 const total=Math.max(0,subtotal-discount);
 const lookup="HARE-"+Date.now().toString(36).toUpperCase()+"-"+Math.random().toString(36).slice(2,6).toUpperCase();
 const tx=db.transaction(()=>{
  db.prepare("INSERT INTO orders(lookup_code,player_name,note,items_json,subtotal,discount,total,discount_code) VALUES(?,?,?,?,?,?,?,?)")
   .run(lookup,player,note,JSON.stringify(normalized),subtotal,discount,total,usedCode);
  if(usedCode)db.prepare("UPDATE codes SET used=used+1 WHERE lower(code)=lower(?)").run(usedCode);
 });
 tx(); res.json({ok:true,lookup_code:lookup,total});
});
app.get("/api/orders/:code",(req,res)=>{
 const o=one("SELECT lookup_code,official_code,player_name,items_json,subtotal,discount,total,discount_code,status,created_at,completed_at FROM orders WHERE upper(lookup_code)=upper(?)",String(req.params.code||""));
 if(!o)return res.status(404).json({error:"Không tìm thấy đơn. Hãy kiểm tra lại mã tra cứu."});
 res.json({...o,items:JSON.parse(o.items_json)});
});
app.get("/api/admin/orders",adminOnly,(req,res)=>res.json(all("SELECT * FROM orders ORDER BY id DESC")));
app.patch("/api/admin/orders/:id/complete",adminOnly,(req,res)=>{
 const id=safeInt(req.params.id), o=one("SELECT * FROM orders WHERE id=?",id);
 if(!o)return res.status(404).json({error:"Không tìm thấy đơn."});
 if(o.status!=="completed"){
  const next=one("SELECT COUNT(*) n FROM orders WHERE official_code IS NOT NULL").n+1;
  const official="#"+String(next).padStart(10,"0");
  db.prepare("UPDATE orders SET status='completed',official_code=?,completed_at=CURRENT_TIMESTAMP WHERE id=?").run(official,id);
 }
 res.json({ok:true});
});
app.post("/api/complaints",(req,res)=>{
 const order=String(req.body.order_code||"").slice(0,80), message=String(req.body.message||"").trim();
 if(!message||message.length>1000)return res.status(400).json({error:"Vui lòng nhập nội dung khiếu nại."});
 db.prepare("INSERT INTO complaints(order_code,message) VALUES(?,?)").run(order,message);res.json({ok:true});
});
app.get("/api/admin/complaints",adminOnly,(req,res)=>res.json(all("SELECT * FROM complaints ORDER BY id DESC")));

app.listen(PORT,()=>console.log(`SHOP HARE running on port ${PORT}`));
