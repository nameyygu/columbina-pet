package cn.moon.pet;

import android.app.AlertDialog;
import android.database.Cursor;
import android.graphics.Bitmap;
import java.util.*;
import cn.moon.pet.MemoryRules.Line;
import java.util.function.Consumer;
import org.json.*;
import static cn.moon.pet.Moon.*;

final class Memo {
    static boolean custom(){String s=get("relation","").trim();return !s.isEmpty()&&!s.equals("自然相处");}

    static List<Line> recent(FactStore store,long end,int count,boolean manual){
        List<Line> rows=new ArrayList<>();
        String kinds=store==FactStore.PRIVATE?
            (manual&&flag("plus_images")?"'intimate_me','intimate_her','intimate_photo','intimate_screen','intimate_photoReply','intimate_screenReply'":"'intimate_me','intimate_her'"):
            manual&&flag("plus_images")?"'me','her','screen','photo','screenReply','photoReply'":"'me','her'";
        try(Cursor c=db.rawQuery("SELECT id,kind,body FROM entries WHERE (stamp,id)<=(?,?) AND kind IN ("+kinds+") ORDER BY stamp DESC,id DESC LIMIT "+count,new String[]{""+(end==Long.MAX_VALUE?end:Lan.number("SELECT stamp FROM entries WHERE id=?",""+end)),""+end})){
            while(c.moveToNext()){
                String k=c.getString(1);
                boolean her=k.endsWith("her")||k.endsWith("Reply");
                rows.add(new Line(c.getLong(0),MemoryRules.speaker(her,custom()),ChatTone.display(k,c.getString(2))));
            }
        }
        Collections.reverse(rows);
        return rows;
    }
    static boolean intact(List<Line> rows){
        for(Line l:rows)try(Cursor c=db.rawQuery("SELECT 1 FROM entries WHERE id=?",new String[]{""+l.id()})){
            if(!c.moveToFirst())return false;
        }
        return true;
    }
    static void recover(FactStore store,String reply,long session){
        List<Line> rows=recent(store,Long.MAX_VALUE,8,false);
        if(rows.isEmpty())return;
        summarize(store,rows,rows.size()-1,reply,false,note->{
            if(session!=AccountSync.memorySession()||!store.mayWrite()||!intact(rows))return;
            if(note.isEmpty())toast("未提取到新记忆，可长按消息手动保存");
            else AccountSync.writeIfCurrent(session,()->remember(store,note));
        });
    }
    static void summarize(FactStore store,List<Line> rows,int start,String reply,boolean retry,Consumer<String> done){
        boolean auto=reply!=null;
        String url=get("url",""),model=get("model",""),token=get("token","");
        ApiFormat format=ApiFormat.current();
        boolean exact=flag("exact");
        pool.execute(()->{
            String value="";
            try{
                if(!store.visible()||(auto&&!store.mayWrite())||!intact(rows))throw new IllegalStateException();
                JSONArray data=new JSONArray();
                for(int i=0;i<rows.size();i++){
                    Line l=rows.get(i);
                    if(auto&&i<start&&!l.role().equals("哥伦比娅")&&!MemoryRules.allowed(l.text()))continue;
                    if(!FactStore.safe(l.text())){
                        if(i>=start)throw new IllegalArgumentException();
                        continue;
                    }
                    data.put(new JSONObject().put("来源",l.role()).put("选中",i>=start).put("内容",clip(l.text(),1500)));
                }
                if(auto&&FactStore.safe(reply))data.put(new JSONObject().put("来源","哥伦比娅").put("选中",true).put("内容",clip(reply,1500)));
                String system=MemoryRules.SUMMARY+(auto?MemoryRules.AUTO:retry?MemoryRules.RETRY:"");
                if(!url.equals(get("url",""))||!token.equals(get("token","")))throw new IllegalStateException();
                Brain.Body body=new Brain.Body(format,ApiFormat.modelId(url,model),system,
                    new JSONArray().put(Brain.msg("user",data.toString())),"","",new Bitmap[0]);
                String raw=format.reply(Brain.routed(format.endpoint(url,body.model,exact),body,crypt(token,false),null)).trim();
                value=MemoryRules.named(MemoryRules.parse(raw),custom());
            }catch(Exception ignored){/* Keep provider errors and private text out of logs. */}
            String result=value;
            ui.post(()->done.accept(result));
        });
    }

    static void choose(Main a,FactStore store,long id,String original){
        if(!store.visible())return;
        List<Line> rows=recent(store,id,24,true);
        int n=rows.size();
        if(n==0||rows.get(n-1).id()!=id){a.fact(store,-1,clip(original,400),false);return;}
        String[] labels=new String[n];
        boolean[] checked=new boolean[n];
        checked[n-1]=true;
        for(int i=0;i<n;i++)labels[i]=rows.get(i).role()+"："+clip(rows.get(i).text(),60);
        AlertDialog dialog=new AlertDialog.Builder(a).setTitle("选择消息 · 可多选")
            .setMultiChoiceItems(labels,checked,(d,i,on)->checked[i]=on)
            .setNegativeButton("取消",null).setNeutralButton("保存原文",null)
            .setPositiveButton("AI 总结",null).show();
        dialog.getListView().setSelection(n-1);
        for(int button:new int[]{-1,-3})dialog.getButton(button).setOnClickListener(v->{
            if(!store.visible())return;
            MemoryRules.Selection pick=MemoryRules.select(rows,checked);
            if(pick==null){toast("请先选择消息");return;}
            String text=pick.original();
            if(button==-3){
                dialog.dismiss();preview(a,store,text,null);return;
            }
            if(!Brain.ready()){toast("请先配置 AI，或选择保存原文");return;}
            List<Line> context=pick.rows();
            int prefix=pick.prefix();
            a.confirm("将选中消息和此前 "+prefix+" 条同区上下文的文字（每条最多 1500 字）发给已配置的 AI 总结，不发送图片。可编辑后再保存。",()->{
                dialog.dismiss();generate(a,store,context,prefix,text,false);
            });
        });
    }
    static void generate(Main a,FactStore store,List<Line> context,int start,String raw,boolean retry){
        if(!store.visible()||!intact(context))return;
        AlertDialog wait=new AlertDialog.Builder(a).setMessage("正在总结…").setNegativeButton("取消",null).show();
        summarize(store,context,start,null,retry,note->{
            if(a.isDestroyed()||a.isFinishing()||!wait.isShowing())return;
            wait.dismiss();
            if(!store.visible()||!intact(context))return;
            if(note.isEmpty())toast("没有生成摘要，已显示原文，可编辑或重试");
            preview(a,store,note.isEmpty()?raw:note,()->generate(a,store,context,start,raw,true));
        });
    }
    static void preview(Main a,FactStore store,String text,Runnable retry){
        android.widget.EditText e=new android.widget.EditText(a);
        e.setText(text);e.setMaxLines(8);e.setHint("编辑记忆，最多 400 字");
        AlertDialog.Builder b=new AlertDialog.Builder(a).setTitle(store==FactStore.PRIVATE?"编辑亲密记忆":"编辑记忆")
            .setView(e).setPositiveButton("确认保存",null).setNegativeButton("取消",null);
        if(retry!=null)b.setNeutralButton("重新总结",(d,i)->retry.run());
        AlertDialog d=b.show();
        d.getButton(-1).setOnClickListener(v->{
            String note=e.getText().toString().trim();
            if(note.isEmpty()||note.length()>400){e.setError("请输入 1–400 字");return;}
            if(!store.visible())return;
            try(android.database.sqlite.SQLiteStatement st=db.compileStatement(store.autoInsert)){
                st.bindString(1,note);st.bindLong(2,System.currentTimeMillis());st.bindString(3,note);
                toast(st.executeInsert()==-1?"已有相同记忆":store==FactStore.PRIVATE?"已保存到亲密长期记忆":"已保存到长期记忆");
                d.dismiss();
            }catch(android.database.SQLException failed){toast("保存失败，请重试");}
        });
    }
}
