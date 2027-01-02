package cn.moon.pet;
import static cn.moon.pet.Moon.*;
import android.database.Cursor;
import android.widget.*;
import java.util.*;
import java.net.*;
import java.util.concurrent.*;
import org.json.*;

final class Lan {
    static final String[] TABLES={"entries"};
    static final String KIND="me|her|photo|screen|photoReply|screenReply|fact";
    private static volatile String owner="";
    private static volatile long expiresAt;
    static boolean signedIn(){return !owner.isEmpty()&&System.currentTimeMillis()<expiresAt;}
    static String owner()throws java.io.IOException{
        String value=owner;
        if(value.isEmpty()||!signedIn())throw new java.io.IOException("account");
        return value;
    }
    static boolean hasPairs(){return signedIn()&&!get("lanPairs","").isEmpty();}
    static void forgetHistory(){
        if(number("SELECT count(*) FROM sqlite_master WHERE type='table' AND name='lan_map'")!=0)
            db.delete("lan_map",null,null);
    }
    static synchronized void bind(JSONObject account,boolean switching){
        String user=account==null||account.optString("refresh","").isEmpty()?"":account.optString("user","");
        if(!user.matches("[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}"))user="";
        String previous=get("lanOwner","");
        if(switching||!previous.equals(user)||user.isEmpty()&&flag("lanOn")){
            String bindTo=previous.isEmpty()?user:previous;
            if(!bindTo.isEmpty())db.execSQL("INSERT OR IGNORE INTO lan_history SELECT id,? FROM entries WHERE kind IN ('me','her','photo','screen','photoReply','screenReply')",new Object[]{bindTo});
            forgetHistory();
            owner="";expiresAt=0;invite="";expires=0;
            prefs.edit().putString("lanOn","0").putString("lanOwner",user)
                .remove("lanLast").remove("lanAuto").remove("lanPairs").remove("lanKey")
                .remove("lanServe").remove("lanServeKey").remove("lanHost").apply();
            reset();
        }
        expiresAt=account==null?0:account.optLong("expires");
        owner=user;
    }

    static long version(){
        return number("SELECT value FROM lan_version");
    }
    static void mediaSetup(){
        db.execSQL("CREATE TABLE IF NOT EXISTS lan_history(id INTEGER PRIMARY KEY,owner TEXT NOT NULL)");
        db.execSQL("CREATE TRIGGER IF NOT EXISTS lan_history_drop AFTER DELETE ON entries BEGIN DELETE FROM lan_history WHERE id=OLD.id; END");
        db.execSQL("CREATE TABLE IF NOT EXISTS media_links(id INTEGER PRIMARY KEY,pair TEXT NOT NULL)");
        db.execSQL("CREATE INDEX IF NOT EXISTS media_group ON media_links(pair)");
        db.execSQL("CREATE TRIGGER IF NOT EXISTS media_drop AFTER DELETE ON entries BEGIN DELETE FROM media_links WHERE id=OLD.id; END");
    }
    static void link(long id,String pair){
        if(id>0&&pair.matches("[0-9a-f-]{32,64}"))db.execSQL("INSERT OR REPLACE INTO media_links VALUES(?,?)",new Object[]{id,pair});
    }
    static String mediaSig(String b,boolean pin,String pair,String note)throws Exception{
        return pair.isEmpty()?signature(b,pin):signature(b+"|"+pair+"|"+note,pin);
    }
    static void setup(){
        mediaSetup();
        db.execSQL("CREATE TABLE IF NOT EXISTS lan_version(value INTEGER)");
        db.execSQL("INSERT INTO lan_version SELECT 0 WHERE NOT EXISTS(SELECT 1 FROM lan_version)");
        for(String t:new String[]{"entries","plus_image_notes"})
            for(String action:new String[]{"INSERT","DELETE","UPDATE"})
                db.execSQL("CREATE TRIGGER IF NOT EXISTS lan_change_"+t+action+" AFTER "+action+" ON "+t+
                    " BEGIN UPDATE lan_version SET value=value+1; END");
        db.execSQL("CREATE TABLE IF NOT EXISTS lan_map(uid TEXT PRIMARY KEY,src INTEGER,rid INTEGER,rev INTEGER,sig TEXT,UNIQUE(src,rid))");
        for(int s=0;s<TABLES.length;s++){
            String table=TABLES[s];
            db.execSQL("CREATE TRIGGER IF NOT EXISTS lan_drop_"+table+" AFTER DELETE ON "+table+
                " BEGIN UPDATE lan_map SET rid=NULL,rev=(rev/2+1)*2,sig='' WHERE src="+s+" AND rid=OLD.id; END");
        }
    }
    static long number(String sql,String... args){
        try(Cursor c=db.rawQuery(sql,args)){return c.moveToFirst()?c.getLong(0):0;}
    }
    static String signature(String text,boolean pin)throws Exception{
        return LanWire.digest((pin?"1":"0")+text);
    }
    static void map(String id,int s,long rid,long v,String sig){
        db.execSQL("INSERT OR REPLACE INTO lan_map VALUES(?,?,?,?,?)",new Object[]{id,s,rid==0?null:rid,v,sig});
    }
    static JSONArray scan(Map<String,Long> known)throws Exception{
        JSONArray rows=new JSONArray();
        String pair="";
        String user=owner();
        db.execSQL("INSERT OR IGNORE INTO lan_history SELECT id,? FROM entries WHERE kind IN ('me','her','photo','screen','photoReply','screenReply')",new Object[]{user});
        for(int s=0;s<TABLES.length;s++){
            String sql="SELECT e.id,e.kind,e.body,e.stamp,e.pin,m.uid,m.rev,m.sig,n.note,l.pair FROM "+TABLES[s]+
                " e LEFT JOIN media_links l ON l.id=e.id LEFT JOIN lan_map m ON m.src=0 AND m.rid=e.id"+
                " LEFT JOIN plus_image_notes n ON n.reply=e.id AND n.source IN (SELECT id FROM lan_history WHERE owner=?)"+
                " LEFT JOIN lan_history h ON h.id=e.id WHERE e.kind='fact' OR h.owner=? ORDER BY e.id";
            try(Cursor c=db.rawQuery(sql,new String[]{user,user})){
                while(c.moveToNext()){
                    long rid=c.getLong(0),ts=c.getLong(3),v=c.getLong(6);
                    String k=c.getString(1),b=c.getString(2),id=c.getString(5);
                    if(k==null||!k.matches(KIND)||b==null){pair="";continue;}
                    boolean pin=c.getInt(4)!=0;
                    String note=k.endsWith("Reply")&&!c.isNull(8)?c.getString(8):"";
                    String ref=c.isNull(9)?"":c.getString(9);
                    if(k.equals("photo")||k.equals("screen")){
                        pair=ref.isEmpty()?(id==null?LanWire.digest("0|"+k+"|"+ts+"|"+b):id):ref;
                    }else if(k.endsWith("Reply"))pair=ref.isEmpty()?pair:ref;
                    else pair="";
                    if(!pair.isEmpty()&&ref.isEmpty())link(rid,pair);
                    String sig=mediaSig(b,pin,pair,note);
                    if(id==null){
                        id=LanWire.digest("0|"+k+"|"+(k.equals("fact")?0:ts)+"|"+b);
                        if(number("SELECT count(*) FROM lan_map WHERE uid=?",id)>0)id=LanWire.digest(UUID.randomUUID().toString());
                        v=pin?2:1;map(id,s,rid,v,sig);
                    }else if(!sig.equals(c.getString(7))){
                        v=(v/2+1)*2;map(id,s,rid,v,sig);
                    }

                    if(known.getOrDefault(id,0L)==v)continue;
                    rows.put(new JSONObject().put("id",id).put("v",v).put("k",k).put("i",false).put("b",b)
                        .put("p",pin).put("t",ts).put("pair",pair).put("n",note));
                }
            }
        }
        try(Cursor c=db.rawQuery("SELECT uid,rev FROM lan_map WHERE src=0 AND rid IS NULL",null)){
            while(c.moveToNext())if(known.getOrDefault(c.getString(0),0L)!=c.getLong(1))
                rows.put(new JSONObject().put("id",c.getString(0)).put("v",c.getLong(1)).put("deleted",true));
        }
        return rows;
    }
    static void applyRows(JSONArray list)throws Exception{
        for(int z=0;z<list.length();z++){
            JSONObject x=list.getJSONObject(z);
            String id=x.getString("id");
            long v=x.getLong("v"),rid=0;int s=0;
            if(!id.matches("[0-9a-f]{64}")||v<1||v>=9007199254740988L)throw new IllegalArgumentException();
            try(Cursor c=db.rawQuery("SELECT src,rid,rev FROM lan_map WHERE uid=?",new String[]{id})){
                if(c.moveToFirst()){s=c.getInt(0);rid=c.getLong(1);if(c.getLong(2)>=v)continue;}
            }
            if(s!=0)throw new IllegalArgumentException();
            if(x.optBoolean("deleted")){
                if(rid!=0)db.delete(TABLES[s],"id=?",new String[]{""+rid});
                map(id,s,0,v,"");continue;
            }
            String k=x.getString("k"),b=x.getString("b");
            boolean pin=x.getBoolean("p");
            long stamp=x.getLong("t");
            if(!Boolean.FALSE.equals(x.opt("i"))||!k.matches(KIND)||stamp<0||stamp>8640000000000000L||
               k.equals("fact")&&(b.trim().isEmpty()||b.length()>400))throw new IllegalArgumentException();
            if(k.equals("fact")&&rid==0&&number("SELECT count(*) FROM entries WHERE kind='fact' AND body=?",b)>0){
                if(pin)db.execSQL("UPDATE entries SET pin=1 WHERE kind='fact' AND body=? AND pin=0",new Object[]{b});
                continue;
            }
            int target=0;
            String kind=k;
            if(rid!=0){
                if(s!=target||number("SELECT count(*) FROM "+TABLES[s]+" WHERE id=? AND kind=?",""+rid,kind)!=1)throw new IllegalArgumentException();
                db.execSQL("UPDATE "+TABLES[s]+" SET body=?,pin=? WHERE id=?",new Object[]{b,pin?1:0,rid});
            }else{
                android.content.ContentValues cv=new android.content.ContentValues();
                cv.put("kind",kind);cv.put("body",b);cv.put("stamp",stamp);cv.put("pin",pin?1:0);cv.put("face",-1);
                rid=db.insertOrThrow(TABLES[target],null,cv);
                if(!k.equals("fact"))db.execSQL("INSERT INTO lan_history VALUES(?,?)",new Object[]{rid,owner()});
            }
            String pair=(k.equals("photo")||k.equals("screen")||k.endsWith("Reply"))?x.optString("pair",""):"";
            if(!pair.matches("[0-9a-f-]{32,64}"))pair="";
            String note=k.endsWith("Reply")?x.optString("n",""):"";
            link(rid,pair);
            map(id,target,rid,v,mediaSig(b,pin,pair,note));
            if(k.endsWith("Reply"))db.execSQL("DELETE FROM plus_image_notes WHERE reply=?",new Object[]{rid});
        }
        // Resolve only after both halves have arrived, never by insertion order.
        for(int i=0;i<list.length();i++){
            JSONObject r=list.getJSONObject(i);
            if(!Boolean.FALSE.equals(r.opt("i"))||r.optBoolean("deleted")||!r.optString("k","").matches("photoReply|screenReply")||r.optString("n","").isEmpty())continue;
            db.execSQL("INSERT OR REPLACE INTO plus_image_notes(source,reply,note) SELECT q.id,a.id,? FROM lan_map m JOIN entries a ON a.id=m.rid JOIN media_links b ON b.id=a.id JOIN media_links l ON l.pair=b.pair JOIN entries q ON q.id=l.id AND a.kind=q.kind||'Reply' JOIN lan_history h ON h.id=q.id AND h.owner=? WHERE m.uid=? AND m.rev=? AND m.src=0 LIMIT 1",new Object[]{r.getString("n"),owner(),r.getString("id"),r.getLong("v")});
        }
    }
    static String chronological(String sql){
        if(sql.equals(ChatTone.SHARED)){
            return sql.replace("SELECT id,kind,body FROM entries","SELECT id,kind,body,stamp FROM entries")
                .replace("r.id=(SELECT min(id) FROM recent WHERE id>u.id)","r.id=CASE WHEN EXISTS(SELECT 1 FROM media_links WHERE id=u.id) THEN (SELECT r2.id FROM media_links q JOIN media_links a ON a.pair=q.pair JOIN recent r2 ON r2.id=a.id AND r2.kind=u.kind||'Reply' WHERE q.id=u.id LIMIT 1) ELSE (SELECT min(id) FROM recent WHERE id>u.id AND NOT EXISTS(SELECT 1 FROM media_links WHERE id=recent.id)) END")
                .replace("ORDER BY id DESC","ORDER BY stamp DESC,id DESC")
                .replace("SELECT role,content FROM (SELECT id,","SELECT role,content FROM (SELECT id,")
                .replace("ORDER BY id","ORDER BY (SELECT stamp FROM entries e WHERE e.id=merged.id),id")
                .replace("FROM pairs) ORDER","FROM pairs) merged ORDER");
        }
        return sql.replace("SELECT id,kind,body FROM entries","SELECT id,kind,body,stamp FROM entries")
            .replace("ORDER BY id DESC","ORDER BY stamp DESC,id DESC").replace("ORDER BY id","ORDER BY stamp,id");
    }
    static final ScheduledExecutorService tasks=Executors.newSingleThreadScheduledExecutor();
    static volatile boolean manual,connected;
    static volatile int generation;
    static volatile String status="尚未连接";
    static volatile ServerSocket listener;
    static volatile DatagramSocket responder;
    static final Set<Socket> guests=ConcurrentHashMap.newKeySet();
    static final Map<String,Long> online=new ConcurrentHashMap<>();
    static final Set<String> requested=ConcurrentHashMap.newKeySet();
    static final Map<String,Client> clients=new ConcurrentHashMap<>();
    static final ExecutorService workers=Executors.newFixedThreadPool(6);
    static final ExecutorService arrivals=Executors.newFixedThreadPool(6);
    static volatile String invite="";
    static volatile long expires;
    static String tag(String code)throws Exception{return "Moon2:"+LanWire.digest(code).substring(0,16);}
    static String label(String code){
        try{return tag(code).substring(6,14);}catch(Exception e){return "设备";}
    }
    // Record: direction (in/out), type, credential, private address list.
    static synchronized List<String[]> devices()throws Exception{
        List<String[]> result=new ArrayList<>();
        String stored=get("lanPairs","");
        if(!stored.isEmpty()){
            for(String row:crypt(stored,false).split(";"))if(!row.isEmpty())result.add(row.split("[|]",-1));
        }else{
            if(!get("lanKey","").isEmpty())result.add(new String[]{"out","旧主机",crypt(get("lanKey",""),false),get("lanHost","")});
            if(!get("lanServeKey","").isEmpty()&&flag("lanServe"))result.add(new String[]{"in","旧手机",crypt(get("lanServeKey",""),false),""});
        }
        return result;
    }
    static synchronized void store(List<String[]> rows)throws Exception{
        StringJoiner text=new StringJoiner(";",";","");
        for(String[] row:rows)text.add(String.join("|",row));
        put("lanPairs",crypt(text.toString(),true));
        put("lanKey","");put("lanHost","");put("lanServeKey","");put("lanServe","0");
    }
    static synchronized List<String> keys()throws Exception{
        List<String> keys=new ArrayList<>();
        for(String[] row:devices())if(row[0].equals("in"))keys.add(row[2]);
        if(expires>System.currentTimeMillis()&&!invite.isEmpty())keys.add(invite);
        return keys;
    }
    static synchronized boolean acceptKey(String code,int g,boolean hello)throws Exception{
        if(!hosting(g))return false;
        List<String[]> rows=devices();
        for(String[] row:rows)if(row[0].equals("in")&&row[2].equals(code))return true;
        if(!hello||!code.equals(invite)||System.currentTimeMillis()>=expires||rows.size()>=6)return false;
        rows.add(new String[]{"in","手机",code,""});store(rows);invite="";return true;
    }
    static boolean hosting(int g){return g==generation&&signedIn()&&flag("lanOn");}
    static void start(){tasks.scheduleWithFixedDelay(Lan::tick,1,4,TimeUnit.SECONDS);}
    static void closeServer(){
        for(java.io.Closeable s:new java.io.Closeable[]{listener,responder})if(s!=null)try{s.close();}catch(Exception ignored){}
        for(Socket s:guests)try{s.close();}catch(Exception ignored){}
    }
    static void disconnect(){for(Client c:clients.values())c.disconnect();clients.clear();}
    static synchronized void reset(){
        generation++;closeServer();disconnect();online.clear();requested.clear();manual=false;connected=false;status="等待连接";
        tasks.execute(Lan::tick);
    }
    static synchronized void tick(){
        if(!flag("lanOn"))return;
        if(!signedIn()){
            if(connected||!clients.isEmpty()||listener!=null&&!listener.isClosed())reset();
            return;
        }
        try{
            int g=generation;
            List<String[]> rows=devices();
            if(!keys().isEmpty()){
                try{serve(g);}catch(Exception e){status="监听失败，请检查端口";}
            }else if(listener!=null&&!listener.isClosed())closeServer();
            for(String[] r:rows){
                if(manual)requested.add(r[2]);
                if(!r[0].equals("out"))continue;
                Client c=clients.computeIfAbsent(r[2],k->new Client(r,g));
                if(c.running.compareAndSet(false,true))workers.execute(()->{try{c.tick();}finally{c.running.set(false);}});
            }
            manual=false;
            connected=online.values().stream().anyMatch(t->System.currentTimeMillis()-t<16000);
        }catch(Exception e){status="无法读取配对，请检查本机存储";}
    }
    static String ips(){
        StringJoiner ips=new StringJoiner(" / ");
        try{
            for(NetworkInterface n:Collections.list(NetworkInterface.getNetworkInterfaces()))
                for(InetAddress ip:Collections.list(n.getInetAddresses()))
                    if(ip instanceof Inet4Address&&ip.isSiteLocalAddress())ips.add(ip.getHostAddress());
        }catch(Exception ignored){}
        return ips.length()==0?"未找到内网地址":ips.toString();
    }
    static InetAddress address(String host)throws Exception{
        InetAddress ip;
        if(host.isEmpty()){
            try(DatagramSocket socket=new DatagramSocket(LanWire.PORT)){
                socket.setSoTimeout(3900);
                DatagramPacket p=new DatagramPacket(new byte[32],32);socket.receive(p);
                if(!"MoonLAN1".equals(new String(p.getData(),0,p.getLength(),"UTF-8")))throw new java.io.IOException();
                ip=p.getAddress();
            }
        }else{
            if(!host.matches("[0-9]{1,3}([.][0-9]{1,3}){3}"))throw new java.io.IOException();
            ip=InetAddress.getByName(host);
        }
        if(!(ip instanceof Inet4Address)||!ip.isSiteLocalAddress())throw new java.io.IOException();
        return ip;
    }
    static void discovery(int g){
        try(DatagramSocket d=new DatagramSocket(LanWire.PORT+1)){
            if(!hosting(g))return;
            responder=d;
            while(hosting(g)){
                DatagramPacket packet=new DatagramPacket(new byte[32],32);
                d.receive(packet);
                if(!packet.getAddress().isSiteLocalAddress()||packet.getLength()!=22)continue;
                String match=new String(packet.getData(),0,22,"UTF-8");
                for(String code:keys())if(match.equals(tag(code))){d.send(packet);break;}
            }
        }catch(Exception ignored){}
    }
    static void serve(int g)throws Exception{
        if(listener!=null&&!listener.isClosed())return;
        ServerSocket server=new ServerSocket();server.setReuseAddress(true);
        try{server.bind(new InetSocketAddress(LanWire.PORT),6);}catch(Exception e){server.close();throw e;}
        listener=server;
        new Thread(()->discovery(g),"Plus-discovery").start();
        new Thread(()->{
            try(ServerSocket resource=server){
                while(hosting(g)){
                    Socket socket=server.accept();
                    if(!hosting(g)||guests.size()>=6||!(socket.getInetAddress() instanceof Inet4Address)||!socket.getInetAddress().isSiteLocalAddress()){
                        socket.close();continue;
                    }
                    guests.add(socket);arrivals.execute(()->receive(socket,g));
                }
            }catch(Exception ignored){}
        },"Plus-host").start();
    }
    static void receive(Socket socket,int g){
        try(Socket resource=socket){
            List<String> options=keys();
            if(options.isEmpty()||!hosting(g))return;
            PhonePeer peer=new PhonePeer();
            try(LanWire wire=new LanWire(socket,null,options.get(0))){
                socket.setSoTimeout(6000);
                while(hosting(g)){
                    JSONObject req=wire.receive(options);
                    if(!hosting(g))break;
                    String code=wire.authenticated;
                    if(!acceptKey(code,g,req.optBoolean("hello")))break;
                    online.put(code,System.currentTimeMillis());
                    boolean manual=requested.contains(code);
                    socket.setSoTimeout(30000);
                    boolean both=flag("lanAuto")&&req.optBoolean("auto");
                    boolean enabled=manual||req.optBoolean("manual")||both;
                    connected=true;
                    if(req.optBoolean("hello")){
                        boolean go=!busy&&enabled&&(manual||req.optBoolean("manual")||req.optBoolean("dirty")||peer.last<0||version()!=peer.last);
                        status=busy?"等待聊天结束":both?"手机已连接 · 自动":"手机已连接 · 手动";
                        wire.answer(new JSONObject().put("phone",true).put("go",go).put("manual",manual).put("auto",flag("lanAuto")));
                    }else if(!enabled||busy){
                        wire.answer(new JSONObject().put("wait",true));
                    }else{
                        JSONObject response;
                        db.beginTransaction();
                        try{
                            setup();response=peer.exchange(req);
                            if(!hosting(g))throw new java.io.IOException();
                            db.setTransactionSuccessful();
                        }finally{db.endTransaction();}
                        wire.answer(response);
                        if(!req.optBoolean("inventory")&&hosting(g)){
                            requested.remove(code);status="手机已连接 · 已同步";
                            put("lanLast",new java.text.SimpleDateFormat("MM-dd HH:mm:ss",Locale.CHINA).format(new Date()));
                            ui.post(()->{if(main!=null&&"chat".equals(main.screen)&&!busy)main.refresh();});
                        }
                    }
                }
            }
        }catch(Exception ignored){}finally{guests.remove(socket);}
    }
    static class Client{
        final String code,addresses;
        final int g;
        final java.util.concurrent.atomic.AtomicBoolean running=new java.util.concurrent.atomic.AtomicBoolean();
        final Map<String,Long> known=new HashMap<>();
        boolean inventory,manual;
        volatile String status="等待连接";
        volatile LanWire conn;
        long nextTry,lastVersion=-1;int failures;
        Client(String[] row,int generation){code=row[2];addresses=row[3];g=generation;}
        void disconnect(){
            lastVersion=-1;LanWire wire=conn;conn=null;
            if(wire!=null)try{wire.close();}catch(Exception ignored){}
        }
        InetAddress locate()throws Exception{
            if(failures>0||addresses.isEmpty()){
                try(DatagramSocket d=new DatagramSocket()){
                    d.setBroadcast(true);d.setSoTimeout(1200);
                    byte[] q=tag(code).getBytes("UTF-8");
                    Set<InetAddress> dest=new HashSet<>();dest.add(InetAddress.getByName("255.255.255.255"));
                    for(NetworkInterface n:Collections.list(NetworkInterface.getNetworkInterfaces()))
                        for(InterfaceAddress a:n.getInterfaceAddresses())if(a.getBroadcast()!=null&&a.getAddress().isSiteLocalAddress())dest.add(a.getBroadcast());
                    for(InetAddress ip:dest)try{d.send(new DatagramPacket(q,q.length,ip,LanWire.PORT+1));}catch(Exception ignored){}
                    DatagramPacket packet=new DatagramPacket(new byte[32],32);d.receive(packet);
                    if(packet.getAddress().isSiteLocalAddress()&&tag(code).equals(new String(packet.getData(),0,packet.getLength(),"UTF-8")))return packet.getAddress();
                }catch(Exception ignored){}
            }
            String[] candidates=addresses.split(",");
            return address(candidates[failures%candidates.length]);
        }
        void rememberVersions(JSONArray list)throws Exception{
            for(int i=0;i<list.length();i++){JSONObject r=list.getJSONObject(i);known.put(r.getString("id"),r.getLong("v"));}
        }
        synchronized void tick(){
            if(g!=generation)return;
            if(requested.remove(code))manual=true;
            if(!hosting(g)||!manual&&System.currentTimeMillis()<nextTry)return;
            try{

                if(conn==null){
                    status="正在连接主机…";
                    String key=code;
                    LanWire opened=new LanWire(locate(),key);
                    if(g!=generation){opened.close();return;}
                    conn=opened;known.clear();inventory=true;
                }
                LanWire wire=conn;
                long version=lastVersion<0?-1:version();
                JSONObject hi=wire.ask(new JSONObject().put("dirty",version<0||version!=lastVersion).put("hello",true).put("manual",manual).put("auto",flag("lanAuto")));
                if(g!=generation)return;
                online.put(code,System.currentTimeMillis());connected=true;failures=0;nextTry=0;
                if(hi.optBoolean("manual")&&hi.optBoolean("go"))manual=true;
                if(!hi.optBoolean("go")||busy){status=busy?"等待聊天结束":hi.optBoolean("auto")&&flag("lanAuto")?"已连接 · 自动同步":"已连接 · 手动同步";return;}
                boolean phone=hi.optBoolean("phone");
                if(phone){inventory=true;known.clear();}
                JSONArray rows;
                db.beginTransaction();
                try{
                    if(!hosting(g))return;
                    setup();version=version();rows=scan(known);db.setTransactionSuccessful();
                }finally{db.endTransaction();}
                if(g!=generation||busy)return;
                if(inventory){
                    JSONArray versions=new JSONArray();
                    for(int i=0;i<rows.length();i++){
                        JSONObject r=rows.getJSONObject(i);
                        versions.put(new JSONArray().put(r.getString("id")).put(r.getLong("v")));
                    }
                    if(phone)versions=PhonePeer.inventory(rows);
                    JSONObject index=wire.ask(new JSONObject().put("inventory",true).put("versions",versions).put("rows",new JSONArray())
                        .put("manual",manual||hi.optBoolean("manual")).put("auto",flag("lanAuto")));
                    if(g!=generation||index.optBoolean("wait"))return;
                    JSONArray remote=index.getJSONArray("versions"),delta=new JSONArray();
                    for(int i=0;i<remote.length();i++){
                        JSONArray pair=remote.getJSONArray(i);known.put(pair.getString(0),pair.getLong(1));
                    }
                    for(int i=0;i<rows.length();i++){
                        JSONObject r=rows.getJSONObject(i);
                        if(known.getOrDefault(r.getString("id"),0L)<r.getLong("v"))delta.put(r);
                    }
                    rows=delta;inventory=false;
                }
                JSONObject res=wire.ask(new JSONObject().put("manual",manual||hi.optBoolean("manual")).put("auto",flag("lanAuto")).put("rows",rows));
                if(g!=generation)return;
                if(res.optBoolean("wait")){if(hi.optBoolean("manual"))manual=true;status="等待主机空闲";return;}
                JSONArray incoming=res.getJSONArray("rows");
                if(incoming.length()>0){
                    db.beginTransaction();
                    try{
                        scan(known);applyRows(incoming);
                        if(!hosting(g))throw new java.io.IOException();
                        db.setTransactionSuccessful();
                    }finally{db.endTransaction();}
                    ui.post(()->{if(main!=null&&"chat".equals(main.screen)&&!busy)main.refresh();});
                }
                lastVersion=version;
                rememberVersions(rows);rememberVersions(incoming);
                status="已连接 · 已同步";
                if(manual||rows.length()+incoming.length()>0||get("lanLast","").isEmpty())
                    put("lanLast",new java.text.SimpleDateFormat("MM-dd HH:mm:ss",Locale.CHINA).format(new Date()));
                if(manual)ui.post(()->toast("设备 "+label(code)+" 已同步"));
                manual=false;
            }catch(Exception e){
                disconnect();if(g!=generation)return;online.remove(code);
                status="size".equals(e.getMessage())?"数据超过单批上限":"未同步 · 检查地址、配对码、防火墙或热点隔离";
                manual=false;nextTry=System.currentTimeMillis()+Math.min(60000,4000L<<Math.min(4,failures++));
            }
        }
    }
    static void before(Runnable action){
        tasks.execute(Lan::tick);ui.postDelayed(action,900);
    }
    static void page(Main a){PairPage.show(a);}
}
