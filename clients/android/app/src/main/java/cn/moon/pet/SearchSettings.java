package cn.moon.pet;

import android.app.Activity;
import android.app.AlertDialog;
import android.text.InputType;
import android.widget.EditText;
import android.view.WindowManager;
import android.view.View;

public final class SearchSettings implements Runnable {
    private final Activity a;
    public SearchSettings(Activity a){this.a=a;}
    public void run(){
        final EditText input=new EditText(a);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        input.setSingleLine(true);
        input.setSaveEnabled(false);
        input.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        input.setHint(Moon.get(Plus.KEY,"").isEmpty()?"Tavily API Key":"已设置 · 输入新密钥可替换");
        AlertDialog dialog=new AlertDialog.Builder(a)
            .setTitle("联网搜索 · Tavily")
            .setMessage("请使用 Tavily 的独立密钥，不要填写聊天密钥。搜索会将本次关键词发给 Tavily，网页摘要会随问题发给聊天模型，可能消耗额度。请勿搜索私人内容。")
            .setView(input).setNegativeButton("取消",null)
            .setNeutralButton("清除",(d,i)->{Moon.put(Plus.KEY,""); Moon.toast("已移除搜索密钥");})
            .setPositiveButton("保存",(d,i)->{
                String s=input.getText().toString().trim();
                if(!s.matches("tvly-[A-Za-z0-9_-]{8,}")){Moon.toast("未更改，请使用 Tavily 密钥");return;}
                try {
                    String encrypted=Moon.crypt(s,true);
                    if(encrypted.isEmpty())throw new IllegalStateException();
                    Moon.put(Plus.KEY,encrypted);
                    Moon.toast("已保存，可发送「搜索 关键词」");
                } catch(Exception e){Moon.toast("未能保存搜索密钥");}
            }).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
    }
}
