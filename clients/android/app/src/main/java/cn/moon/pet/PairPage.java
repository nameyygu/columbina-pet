package cn.moon.pet;
import android.content.Intent;
import android.graphics.*;
import android.widget.*;
import java.util.*;
import java.util.List;
import com.google.zxing.*;
import com.google.zxing.common.*;
import com.google.zxing.qrcode.*;
import static cn.moon.pet.Moon.*;
import static cn.moon.pet.Lan.*;

final class PairPage {
    static final int SCAN=6311,PHOTO=6312;
    static final String WARNING="仅连接登录同一账号的自有设备。确认配对会开启局域网同步，双向合并本机聊天记录、长期记忆和图片摘要，不传原图。删除也会同步。长期记忆的增删会同步到云端，聊天和图片摘要只在设备间传递。";
    static void show(Main a){
        a.section("lan","局域网同步");
        if(!signedIn()){
            a.note("请先在「账号与同步」登录并完成同步，再配对设备。");
            return;
        }
        long session=AccountSync.memorySession();
        TextView info=new TextView(a);info.setTextColor(0xffffffff);a.page.addView(info);
        a.primary("扫一扫",()->a.startActivityForResult(new Intent(a,PairScan.class),SCAN));
        a.item("从相册识别二维码",()->{
            try{a.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"),PHOTO);}
            catch(Exception e){toast("无法打开相册");}
        });
        a.item("显示我的配对二维码",()->a.confirm(WARNING+" 确认允许另一部手机扫码连接？",()->issue(a,session)));
        a.note(WARNING);
        List<String[]> rows;
        try{rows=devices();}catch(Exception e){a.note("配对信息读取失败");return;}
        List<TextView> labels=new ArrayList<>();
        if(!rows.isEmpty())a.note("已保存的设备 · 点设备可解除。首次显示已连接才表示配对成功；若码已过期，请移除后重新扫码。");
        for(String[] row:rows){
            TextView label=new TextView(a);label.setTextColor(0xffffffff);label.setTextSize(16);label.setPadding(12,32,12,32);
            labels.add(label);a.page.addView(label,-1,-2);
            label.setOnClickListener(v->a.confirm("解除设备 "+label(row[2])+"？已合并的记录保留。",()->{
                try{synchronized(Lan.class){
                    if(!signedIn()||session!=AccountSync.memorySession())return;
                    List<String[]> current=devices();current.removeIf(r->r[2].equals(row[2]));store(current);reset();
                }show(a);}catch(Exception e){toast("解除失败");}
            }));
        }
        info.post(new Runnable(){public void run(){
            if(!info.isAttachedToWindow())return;
            if(!signedIn()||session!=AccountSync.memorySession()){show(a);return;}
            try{if(devices().size()!=rows.size()){show(a);return;}}catch(Exception ignored){}
            int count=0;
            for(int i=0;i<rows.size();i++){
                String[] row=rows.get(i);
                boolean live=flag("lanOn")&&System.currentTimeMillis()-online.getOrDefault(row[2],0L)<16000;
                if(live)count++;
                labels.get(i).setText(row[1]+"  "+label(row[2])+"    "+(live?"● 已连接":flag("lanOn")?"○ 等待连接":"已暂停")+"   ›");
            }
            info.setText((flag("lanOn")?"在线 "+count+" / "+rows.size():"同步已关闭")+"   上次同步 "+get("lanLast","暂无"));
            info.postDelayed(this,1800);
        }});
        CheckBox auto=new CheckBox(a);auto.setText("自动同步 · 双方开启生效");auto.setTextColor(0xffffffff);
        auto.setChecked(get("lanAuto","1").equals("1"));auto.setOnCheckedChangeListener((v,on)->put("lanAuto",on?"1":"0"));a.page.addView(auto);
        if(!rows.isEmpty()){
            if(flag("lanOn")){
                a.item("立即同步",()->{manual=true;tasks.execute(Lan::tick);toast("已请求全部设备同步");});
                a.item("暂停同步",()->{invite="";put("lanOn","0");reset();show(a);});
            }else a.item("恢复同步",()->{if(session==AccountSync.memorySession())enable();show(a);});
        }
        a.item("高级设置",()->advanced(a));
    }
    static void enable(){
        if(!signedIn())return;
        put("lanAuto",get("lanAuto","1"));put("lanOn","1");reset();
    }
    static void issue(Main a,long session){
        try{
            if(devices().size()>=6){toast("已达 6 台上限");return;}
            byte[] random=new byte[16];LanWire.RNG.nextBytes(random);
            String code=LanWire.hex(random);
            StringJoiner list=new StringJoiner(",");int n=0;
            for(String ip:ips().split(" / "))if(ip.matches("[0-9.]+")&&n++<6)list.add(ip);
            BitMatrix matrix=new QRCodeWriter().encode("MOON2|PHONE|"+code+"|"+list,BarcodeFormat.QR_CODE,720,720);
            int[] pixels=new int[720*720];
            for(int i=0;i<pixels.length;i++)pixels[i]=matrix.get(i%720,i/720)?Color.BLACK:Color.WHITE;
            ImageView image=new ImageView(a);image.setAdjustViewBounds(true);
            image.setImageBitmap(Bitmap.createBitmap(pixels,720,720,Bitmap.Config.ARGB_8888));
            synchronized(Lan.class){
                if(!signedIn()||session!=AccountSync.memorySession()){toast("请先登录并重新配对");return;}
                invite=code;expires=System.currentTimeMillis()+600000;enable();
            }
            a.section("lan","添加设备");a.note("用另一部手机打开「局域网同步 → 扫一扫」。10 分钟内有效，配对后自动收起。不要分享给他人。");
            a.page.addView(image,-1,-2);
            TextView details=new TextView(a);details.setTextColor(0xffffffff);details.setTextIsSelectable(true);
            a.item("显示 / 隐藏手动配对信息",()->details.setText(details.length()==0?ips()+"\n"+code:""));a.page.addView(details);
            a.item("收起并作废未使用的码",()->{invite="";show(a);});
            image.post(new Runnable(){public void run(){
                if(!image.isAttachedToWindow()){if(code.equals(invite))invite="";return;}
                if(!code.equals(invite)||System.currentTimeMillis()>=expires){show(a);return;}
                image.postDelayed(this,900);
            }});
        }catch(Exception e){toast("二维码生成失败");}
    }
    static void advanced(Main a){
        long session=AccountSync.memorySession();
        a.section("lan","高级设置");
        a.note("需要更新地址？重新输入同一配对码与新地址，会更新原记录。");
        a.note("本机："+ips()+" · TCP 38471 / UDP 38472\n"+status);
        for(Client c:clients.values())a.note(label(c.code)+" · "+c.status);
        EditText ip=a.field("对方内网 IPv4","","留空自动发现",false);
        EditText key=a.field("对方配对码","","32 位",false);key.setInputType(129);
        a.primary("手动添加",()->confirm(a,"MOON2|LAN|"+a.val(key).replace(" ","").toLowerCase(Locale.ROOT)+"|"+a.val(ip)));
        a.item("生成新的本机二维码",()->a.confirm(WARNING,()->issue(a,session)));
        a.item("解除所有配对",()->a.confirm("解除所有设备并关闭同步？本机记录保留。",()->{
            try{synchronized(Lan.class){invite="";store(new ArrayList<>());put("lanOn","0");reset();}show(a);}catch(Exception e){toast("解除失败");}
        }));
        a.item("返回设备列表",()->show(a));
    }
    static String decode(LuminanceSource input)throws Exception{
        return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(input)),Collections.singletonMap(DecodeHintType.TRY_HARDER,true)).getText();
    }
    static void result(Main a,int request,Intent data){
        if(request==SCAN){confirm(a,data.getStringExtra("pair"));return;}
        if(data.getData()==null)return;
        pool.execute(()->{
            try{
                Bitmap bm=ImageDecoder.decodeBitmap(ImageDecoder.createSource(a.getContentResolver(),data.getData()),(decoder,info,src)->{
                    decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                    int edge=Math.max(info.getSize().getWidth(),info.getSize().getHeight());
                    decoder.setTargetSampleSize(Math.max(1,(edge+1599)/1600));
                });
                int w=bm.getWidth(),h=bm.getHeight();int[] pixels=new int[w*h];
                bm.getPixels(pixels,0,w,0,0,w,h);bm.recycle();
                String value=decode(new RGBLuminanceSource(w,h,pixels));
                ui.post(()->confirm(a,value));
            }catch(Exception e){ui.post(()->toast("没有识别到配对二维码"));}
        });
    }
    static void confirm(Main a,String value){
        if(a.isFinishing()||a.isDestroyed())return;
        long session=AccountSync.memorySession();
        if(!signedIn()){toast("请先登录并重新配对");return;}
        try{
            String[] row=PairCode.parse(value);
            if(row[2].equals(invite))throw new IllegalArgumentException();
            a.confirm("连接"+row[1]+" "+label(row[2])+"？"+WARNING,()->{
                try{synchronized(Lan.class){
                    if(!signedIn()||session!=AccountSync.memorySession()){toast("请先登录并重新配对");return;}
                    List<String[]> rows=devices();
                    for(String[] r:rows)if(r[2].equals(row[2])&&r[0].equals("in")){toast("不能添加本机");return;}
                    rows.removeIf(r->r[2].equals(row[2]));
                    if(rows.size()>=6){toast("已达 6 台上限");return;}
                    rows.add(row);store(rows);enable();
                }show(a);}catch(Exception e){toast("设备保存失败");}
            });
        }catch(Exception e){toast("不是有效的其他设备配对码");}
    }
}
