package cn.moon.pet;
import java.io.*;
import java.net.*;
import org.json.*;

// Intercept HTTPS in this test JVM only. The handler never opens a socket.
public class TransportCheck {
    static int calls,code=200;
    static ByteArrayOutputStream bytes;
    static void check(boolean b){if(!b)throw new AssertionError();}
    public static void main(String[] args) throws Exception {
        URL.setURLStreamHandlerFactory(protocol -> {
            if("jar".equals(protocol)||"file".equals(protocol))return null; if(!"https".equals(protocol))throw new AssertionError("unexpected scheme");
            return new URLStreamHandler() {
                protected URLConnection openConnection(URL u) {
                    check("https://api.tavily.com/search".equals(u.toString()));
                    calls++;
                    return new HttpURLConnection(u){
                        public void connect(){}
                        public void disconnect(){}
                        public boolean usingProxy(){return false;}
                        public OutputStream getOutputStream(){
                            check("POST".equals(getRequestMethod())&&!getInstanceFollowRedirects());
                            check("Bearer local-fixture".equals(getRequestProperty("Authorization")));
                            bytes=new ByteArrayOutputStream();return bytes;
                        }
                        public int getResponseCode(){return code;}
                        public InputStream getInputStream() throws IOException {
                            return new ByteArrayInputStream("{\"results\":[{\"url\":\"https://example.org/news\",\"content\":\"这是离线示例\"}]}".getBytes("UTF-8"));
                        }
                    };
                }
            };
        });
        JSONArray h=new JSONArray().put(new JSONObject().put("role","assistant").put("content","旧的截图摘要"))
            .put(new JSONObject().put("role","user").put("content","搜索 天文新闻"));
        String[] r={"测试","",""};
        Plus.prepare(h,"搜索 天文新闻","角色内容",false,false);Plus.finish(r);
        JSONObject sent=new JSONObject(bytes.toString("UTF-8"));
        check(sent.length()==5&&sent.getString("query").equals("天文新闻"));
        check(!sent.toString().matches("(?s).*(角色|截图|local-fixture|历史).*"));
        check(h.getJSONObject(1).getString("content").contains("离线示例"));
        check(r[0].contains("example.org/news"));
        Plus.prepare(h,"搜索 天文新闻","",true,false);
        Plus.prepare(h,"搜索 天文新闻","",false,true);
        Plus.prepare(h,"今天好呀","",false,false);
        Plus.prepare(h,"搜索 我的密码","",false,false);
        check(calls==1);
        code=401; r[0]="答复"; Plus.prepare(h,"今天的新闻","",false,false);Plus.finish(r);
        check(calls==2&&r[0].equals("答复")&&!r[0].contains("example.org"));
        System.out.println("Mock transport PASS: manual + automatic, request scope, no image/proactive/private/ordinary search, citations, HTTP 401 fallback");
    }
}
class Moon {
    static boolean flag(String s){return !Intimacy.KEY.equals(s)&&!"plus_native".equals(s);}
    static String get(String s,String fallback){return "fixture";}
    static String crypt(String s,boolean b){return "local-fixture";}
}
