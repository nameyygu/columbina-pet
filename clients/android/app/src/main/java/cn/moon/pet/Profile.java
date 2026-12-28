package cn.moon.pet;

import java.io.*;
import org.json.*;

final class Profile {
    static JSONObject data;
    static void load() throws IOException, JSONException {
        try(InputStream in=Moon.ctx.getAssets().open("profile.json")){
            data=new JSONObject(Moon.read(in));
        }
        File dir=Moon.ctx.getExternalFilesDir("config");
        if(dir==null)return;
        File file=new File(dir,"profile.json");
        if(!file.isFile())return;
        try(InputStream in=new FileInputStream(file)){
            JSONObject custom=new JSONObject(Moon.read(in));
            if(custom.has("persona") && custom.has("choices"))data=custom;
        }catch(IOException|JSONException ignored){}
    }
    static String line(String key){
        JSONObject choices=data.optJSONObject("choices");
        JSONArray lines=choices==null?null:choices.optJSONArray(key);
        if(lines==null || lines.length()==0)return "我在听。";
        String[] options=new String[lines.length()];
        for(int i=0;i<options.length;i++)options[i]=lines.optString(i);
        return Conversation.vary(options);
    }
}
