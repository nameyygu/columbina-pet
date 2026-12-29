package cn.moon.pet;
import org.json.*;

public class Check {
    static int n;
    static void ok(boolean b){if(!b)throw new AssertionError("failed #"+(n+1)); n++;}
    public static void main(String[] args) throws Exception {
        System.out.println(Plus.sql(false,true));
        System.out.println(Plus.sql(true,true));
        System.out.println(Plus.sql(false,false));
        ok(Plus.prompt("只处理本次截图。",true,true).contains("先前画面资料"));
        ok(Plus.prompt("你看不到对方的屏幕和周围环境。",false,true).contains("此前图片"));
        ok(Plus.prompt("原文",true,false).equals("原文"));
        ok(Plus.query("这是什么？",true)==null);
        ok(Plus.query("最新版本是什么",false)==null);
        ok(Plus.query("最新版本是什么",true)!=null);
        ok(Plus.query("不要搜索最新版本",true)==null);
        ok(Plus.query("搜索 天气\n另外的消息",true)==null);
        ok(Plus.query("搜索 今天上海天气",false).equals("今天上海天气"));
        ok(!Plus.safe("搜索 验证码123456") && !Plus.safe("看刚才的截图") && !Plus.safe("https://example.org"));
        ok(Plus.safe("今天上海天气"));
        JSONArray a=new JSONArray().put(new JSONObject().put("role","user").put("content","旧聊天")).put(new JSONObject().put("role","user").put("content","搜索 测试"));
        ok(!Plus.request("测试").toString().contains("旧聊天"));
        Plus.prepare(a,"搜索 测试","",true,false);
        String[] r={"图","保留",""}; Plus.finish(r); ok(r[0].equals("图"));
        Plus.prepare(a,"搜索 测试","",false,true); Plus.finish(r); ok(r[0].equals("图"));
        Plus.prepare(a,"搜索 测试","",false,false); Plus.finish(r); ok(r[0].contains("未联网"));
        JSONObject good=new JSONObject().put("title","示例").put("url","https://example.org/test").put("content","模拟检索资料");
        JSONObject bad=new JSONObject().put("url","javascript:bad").put("content","错误链接");
        ok(!Plus.attach(a,new JSONObject().put("results",new JSONArray().put(bad))));
        ok(Plus.attach(a,new JSONObject().put("results",new JSONArray().put(bad).put(good))));
        ok(a.getJSONObject(1).getString("content").contains("模拟检索资料"));
        ok(a.getJSONObject(0).getString("content").equals("旧聊天"));
        r=new String[]{"回复","不应写入",""};Plus.finish(r);ok(r[0].contains("https://example.org/test")&&r[1].isEmpty());
        r=new String[]{"下轮","",""};Plus.finish(r);ok(r[0].equals("下轮"));
        System.out.println(n+" offline Java checks passed");
    }
}
