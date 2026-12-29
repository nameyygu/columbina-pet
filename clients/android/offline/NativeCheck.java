package cn.moon.pet;

import java.net.*;
import java.util.*;
import org.json.*;
import android.graphics.Bitmap;

// Only used for compilation and offline tests. Production calls the APK's existing transport.
class Diagnostics {void field(String k,Object v){}}
class Brain {
    static class HttpFailure extends java.io.IOException {
        int status; boolean refusal;
        HttpFailure(int code,String message){super(message);status=code;}
    }
    static class Body {
        JSONObject json;
        JSONObject[] targets=new JSONObject[0];
        String model;
        ApiFormat format;
        String encoded;
        Body(ApiFormat fmt,String m,String s,JSONArray turns,String text,String ref,Bitmap[] bitmaps)throws Exception{
            model=m; format=fmt; json=fmt.payload(m,s,turns,text,ref,targets,"");prepare();
        }
        void prepare(){encoded=json.toString();}
    }
    static JSONObject msg(String role,Object content)throws JSONException{return new JSONObject().put("role",role).put("content",content);}
    static List<Body> calls=new ArrayList<>();
    static List<URL> endpoints=new ArrayList<>();
    static HttpFailure error;
    static JSONObject response;
    static JSONObject http(URL u,Body b,String key,Diagnostics d)throws Exception{
        if(!b.encoded.equals(b.json.toString()))throw new AssertionError("stale wire bytes");
        calls.add(b); endpoints.add(u);
        if(error!=null){HttpFailure one=error;error=null;throw one;}
        return response;
    }
}
public class NativeCheck{
    static int n;
    static void ok(boolean yes){n++;if(!yes)throw new AssertionError("check "+n);}
    static Brain.Body chat(ApiFormat fmt,String model,String question)throws Exception {
        JSONArray a=new JSONArray().put(Brain.msg("user","上轮问题")).put(Brain.msg("assistant","上轮答复")).put(Brain.msg("user",question));
        String sys=Plus.prepare(a,question,"人设",false,false);
        return new Brain.Body(fmt,model,sys,a,question,"",new Bitmap[0]);
    }
    static String run(String host,String model,ApiFormat fmt,String q,String data)throws Exception{
        Brain.calls.clear(); Brain.endpoints.clear();
        Brain.Body b=chat(fmt,model,q);
        Brain.response=new JSONObject(data);
        JSONObject resp=NativeSearch.exchange(fmt.endpoint("https://"+host,model,false),b,"",new Diagnostics());
        String[] result={fmt.reply(resp),"",""};
        Plus.finish(result); return result[0];
    }
    static JSONObject sent(){return Brain.calls.get(0).json;}
    static final String CHAT="{choices:[{message:{content:'好呀'}}]}";
    static final String PLAIN="{output:[{type:'message',content:[{type:'output_text',text:'好呀'}]}]}";
    static final String LOOKUP="{output:[{type:'web_search_call',status:'completed'},{type:'message',content:[{type:'output_text',text:'根据资料',annotations:[{type:'url_citation',url:'https://example.org/article'}]}]}]}";
    public static void main(String[] args)throws Exception{
        String host="api.openai.com/v1",model="gpt-test";
        ApiFormat chat=ApiFormat.CHAT;
        ok(run(host,model,chat,"晚上好",CHAT).equals("好呀")&&!sent().has("tools"));
        Moon.nativeOn=true;
        String r=run(host,model,chat,"晚上好",PLAIN);
        ok(r.equals("好呀")&&Brain.calls.size()==1);
        ok(sent().getString("tool_choice").equals("auto")&&sent().getJSONArray("tools").getJSONObject(0).getString("type").equals("web_search"));
        ok(sent().getJSONArray("input").length()==3&&sent().getString("instructions").startsWith("人设"));
        ok(Brain.endpoints.get(0).toString().equals("https://api.openai.com/v1/responses"));
        r=run(host,model,chat,"这部冷门电影谁执导？",LOOKUP);
        ok(r.equals("根据资料"));
        ok(run(host,model,chat,"今天的新闻",PLAIN).equals("好呀")&&Brain.calls.size()==1);
        ok(run(host,model,chat,"不要联网，最新消息是什么",CHAT).equals("好呀")&&!sent().has("tools"));
        ok(run(host,model,chat,"我的密码",CHAT).equals("好呀")&&!sent().has("tools"));
        ok(run("api.deepseek.com","deepseek-v4-pro",chat,"搜索 月球",LOOKUP).contains("模型联网"));
        ok(Brain.endpoints.get(0).toString().equals("https://api.deepseek.com/responses"));
        ok(run("api.deepseek.com","deepseek-flash",chat,"搜索 新版本",CHAT).contains("未适配")&&!sent().has("tools"));
        ok(run("api.openai.com.other.example/v1",model,chat,"你好",CHAT).equals("好呀")&&!sent().has("tools"));
        ok(NativeSearch.route("CHAT","api.openai.com",model,true,"/v1/chat/completions").isEmpty());
        r=run("openrouter.ai/api/v1",model,chat,"不熟悉的事",PLAIN);
        ok(sent().getJSONArray("tools").getJSONObject(0).getString("type").equals("openrouter:web_search")&&r.equals("好呀"));
        r=run("dashscope.aliyuncs.com/compatible-mode/v1","qwen-test",chat,"查一下谁获奖了？","{choices:[{message:{content:'查到了'}}],search_info:{search_results:[{url:'https://example.org/qwen'}]}}");
        ok(sent().getBoolean("enable_search")&&!sent().getJSONObject("search_options").getBoolean("forced_search")&&r.contains("example.org/qwen"));
        r=run("api.anthropic.com/v1","claude-test",ApiFormat.CLAUDE,"查一下这个","{content:[{type:'text',text:'资料',citations:[{type:'web_search_result_location',url:'https://example.org/a'}]}]}");
        ok(sent().getJSONObject("tool_choice").getString("type").equals("auto")&&r.contains("example.org/a"));
        r=run("generativelanguage.googleapis.com/v1beta","gemini-test",ApiFormat.GEMINI,"搜索 这是哪年？","{candidates:[{content:{parts:[{text:'根据来源'}]},groundingMetadata:{groundingChunks:[{web:{uri:'https://example.org/g'}}]}}]}");
        ok(sent().getJSONArray("tools").getJSONObject(0).has("google_search")&&r.contains("example.org/g"));
        ok(sent().getJSONArray("contents").length()==3);
        ok(run("custom.example/v1",model,ApiFormat.RESPONSES,"搜索 某某",PLAIN).contains("没有返回"));
        Brain.error=new Brain.HttpFailure(400,"tools not supported");
        r=run(host,model,chat,"搜索 最新发布",CHAT);
        ok(Brain.calls.size()==2 && !Brain.calls.get(1).json.has("tools") && r.contains("未联网"));
        Brain.error=new Brain.HttpFailure(401,"authentication");
        try {run(host,model,chat,"你好",CHAT);throw new AssertionError();}
        catch(Brain.HttpFailure e){ok(Brain.calls.size()==1&&e.status==401);}
        Brain.error=new Brain.HttpFailure(400,"tool not allowed");Brain.error.refusal=true;
        try {run(host,model,chat,"你好",CHAT);throw new AssertionError();}
        catch(Brain.HttpFailure e){ok(Brain.calls.size()==1&&e.refusal);}
        Plus.prepare(new JSONArray(),"搜索 测试","",true,false);
        String[] z={"图","",""};Plus.finish(z);ok(z[0].equals("图"));
        Plus.prepare(new JSONArray(),"搜索 测试","",false,true);
        Plus.finish(z);ok(z[0].equals("图"));
        ok(run(host,model,chat,"下轮",PLAIN).equals("好呀"));
        System.out.println(n+" native checks passed (offline simulated provider transport)");
    }
}
