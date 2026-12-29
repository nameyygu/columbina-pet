package cn.moon.pet;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;

public final class Persona implements Runnable {
    static final String KEY="plus_persona_text_v1";
    static final String DEFAULT="旅行者空，她最重要的家人和玩伴。平时叫我「空」。";
    private final Activity host;
    public Persona(Activity host){this.host=host;}
    static boolean valid(String s){
        return s!=null&&!s.trim().isEmpty()&&s.indexOf('\u0000')<0&&s.indexOf('\ufffd')<0
            &&s.getBytes(StandardCharsets.UTF_8).length<=131072;
    }
    static String bundled(Context context)throws IOException{
        String card=StoryMemory.characterCard();
        if(!valid(card))throw new IOException("invalid default card");
        return card;
    }
    static String choose(String saved,String builtIn){return valid(saved)?saved:builtIn;}
    public static String load(Context c)throws IOException{
        return choose(Moon.get(KEY,""),bundled(c));
    }
    public static String relation(){
        String s=Moon.get("relation","");
        return s.trim().isEmpty()||s.trim().equals("自然相处")?DEFAULT:s;
    }
    static void save(String text,String builtIn){
        if(!valid(text))throw new IllegalArgumentException("invalid card");
        Moon.put(KEY,text.equals(builtIn)?"":text);
        Moon.persona=text;
    }
    public void run(){
        final String original;
        try {original=bundled(host);} catch(IOException e){Moon.toast("无法读取内置角色卡");return;}
        final LinearLayout panel=new LinearLayout(host);
        panel.setOrientation(LinearLayout.VERTICAL);
        int pad=(int)(host.getResources().getDisplayMetrics().density*18);
        panel.setPadding(pad,0,pad,0);
        TextView tip=new TextView(host);
        tip.setText("默认使用客户端角色卡。保存后下次对话生效。全文会发给所选 AI，请勿填写隐私或密钥。称呼请在「称呼与关系」中调整。");
        tip.setTextSize(13);
        panel.addView(tip);
        final EditText field=new EditText(host);
        field.setTextSize(15);
        field.setGravity(Gravity.TOP|Gravity.START);
        field.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        field.setMinLines(4);
        field.setMaxLines(13);
        field.setVerticalScrollBarEnabled(true);
        field.setSaveEnabled(false);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        field.setText(Moon.persona);
        field.setSelection(0);
        panel.addView(field,new LinearLayout.LayoutParams(-1,-2));
        File dir=host.getExternalFilesDir("config");
        if(dir!=null&&new File(dir,"persona.txt").isFile()){
            Button importOld=new Button(host);
            importOld.setText("载入原外部角色卡 · 保存后生效");
            importOld.setOnClickListener(v->{
                try{field.setText(StoryMemory.characterCard());field.setSelection(0);}
                catch(Exception e){Moon.toast("读取外部卡失败");}
            });
            panel.addView(importOld);
        }
        AlertDialog d=new AlertDialog.Builder(host).setTitle("人设与角色卡").setView(panel)
            .setNegativeButton("取消",null).setNeutralButton("恢复默认",null).setPositiveButton("保存",null).create();
        d.show();
        d.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v->{
            field.setText(original);field.setSelection(0);Moon.toast("已载入默认角色卡，点保存生效");
        });
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            String s=field.getText().toString();
            if(!valid(s)){field.setError("请填写有效角色卡，UTF-8 不超过 128 KB");return;}
            save(s,original);d.dismiss();Moon.toast("人设已保存，下次对话生效");
        });
    }
}
