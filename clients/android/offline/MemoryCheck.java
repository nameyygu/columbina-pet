package cn.moon.pet;
import org.json.*;
import static cn.moon.pet.MemoryRules.*;
import java.util.*;
import java.nio.charset.StandardCharsets;
public class MemoryCheck {
    static int count;
    static void ok(boolean v){if(!v)throw new AssertionError(count+1);count++;}
    static JSONObject item(String s,boolean pin)throws Exception{return new JSONObject().put("text",s).put("pin",pin);}
    static JSONObject pack(JSONArray n,JSONArray x)throws Exception{
        return new JSONObject(new String(MemoryArchive.encode(n,x),StandardCharsets.UTF_8));
    }
    public static void main(String[] args)throws Exception{
        for(String s:new String[]{"那就记住了哦，名字是雨铃","这个你一定要记住哦","以后不要忘记了哦","这是我们两个人的秘密","我们就这么约定了","以后就这么叫吧","记住这个名字","记住啦","我喜欢雨声","就叫雨铃"})ok(important(s)&&direct(s).isEmpty());
        for(String s:new String[]{"早安","你记住了吗","不要记住我们的约定","翻译这句话：记住","别把这件事记下来","不要保存这个暗号"})ok(!important(s)&&direct(s).isEmpty());
        ok(direct("请记住：我喜欢雨声").equals("我喜欢雨声"));
        ok(direct("帮我记住我爱喝茶").equals("我爱喝茶"));
        for(String s:new String[]{"无","null","验证码1234","a".repeat(401),"[记忆:无]"})ok(clean(s).isEmpty());
        ok(clean(" 雨铃 ").equals("雨铃"));
        JSONArray n=new JSONArray().put(item("茶",false)).put(item("茶",true));
        JSONArray x=new JSONArray().put(item("茶",false)).put(item("雨铃",true));
        JSONObject old=pack(n,null),all=pack(n,x);
        ok(!old.has("intimate")&&old.getInt("version")==1);
        ok(new MemoryArchive(old,true).extra.isEmpty());
        ok(new MemoryArchive(all,false).extra.isEmpty());
        MemoryArchive a=new MemoryArchive(all,true);
        ok(a.normal.equals(Map.of("茶",true)));
        ok(a.extra.equals(Map.of("茶",false,"雨铃",true)));
        for(JSONObject o:new JSONObject[]{pack(n,x).put("version",3),pack(n,x).put("intimate",false),
            pack(n,new JSONArray().put(item(" ",true))),pack(n,new JSONArray().put(item("a".repeat(401),true))),
            pack(n,new JSONArray().put(item("b",true).put("pin","false")))}){
            try{new MemoryArchive(o,true);throw new AssertionError();}catch(java.io.IOException|JSONException expected){count++;}
        }
        List<Line> lines=new ArrayList<>();
        for(int i=0;i<12;i++)lines.add(new Line(i,"用户","line"+i));
        boolean[] checked=new boolean[12];
        ok(select(lines,checked)==null);
        checked[8]=checked[10]=true;
        Selection pick=select(lines,checked);
        ok(pick.prefix()==6&&pick.rows().size()==8);
        ok(pick.rows().get(0).id()==2&&pick.rows().get(7).id()==10);
        ok(pick.original().equals("line8\nline10")&&!pick.rows().contains(lines.get(9)));
        ok(parse("bad").isEmpty()&&parse("{}").isEmpty());
        ok(parse("{\"memory\":\"验证码1234\"}").isEmpty());
        String note=new JSONObject().put("memory","两人约定用雨铃作暗号").toString();
        for(ApiFormat format:ApiFormat.values()){
            JSONArray blocks=new JSONArray().put(new JSONObject().put("text",note));
            JSONObject o=new JSONObject();
            switch(format){
                case CHAT -> o.put("choices",new JSONArray().put(new JSONObject().put("message",new JSONObject().put("content",note))));
                case RESPONSES -> o.put("output",new JSONArray().put(new JSONObject().put("type","message").put("content",blocks)));
                case CLAUDE -> o.put("content",blocks);
                case GEMINI -> o.put("candidates",new JSONArray().put(new JSONObject().put("content",new JSONObject().put("parts",blocks))));
            }
            ok(parse(format.reply(o)).equals("两人约定用雨铃作暗号"));
        }
        ok(speaker(true,false).equals("哥伦比娅")&&speaker(true,true).equals("哥伦比娅"));
        ok(speaker(false,false).equals("空")&&speaker(false,true).equals("旅行者"));
        ok(named("用户与角色约定下棋",false).equals("空与哥伦比娅约定下棋"));
        ok(named("用户被角色称为空。",false).isEmpty());
        ok(named("空喜欢游戏里的角色设计",false).equals("空喜欢游戏里的角色设计"));
        ok(parse("{\"memory\":\"两人约好下棋\",\"followup\":\"由哥伦比娅发起。\"}").equals("两人约好下棋。由哥伦比娅发起。"));
        ok(parse("{\"memory\":\"\",\"followup\":\"下次见\"}").isEmpty());
        ok(parse("{\"memory\":\"约好下棋\",\"followup\":\"密码\"}").isEmpty());
        ok(important("那就约好了")&&!important("不要保存我们的约定"));
        ok(SUMMARY.contains("玩笑")&&GUIDE.contains("哥伦比娅")&&RETRY.contains("先写结论"));
        System.out.println("MemoryCheck PASS: "+count);
    }
}
