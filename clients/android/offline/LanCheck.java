package cn.moon.pet;

import java.io.*;
import java.net.Socket;
import java.util.*;
import java.util.concurrent.*;
import org.json.JSONObject;

final class Lan {
    static final ThreadLocal<String> user=new ThreadLocal<>();
    static String owner()throws IOException{
        if(user.get()==null)throw new IOException("account");
        return user.get();
    }
}

public class LanCheck {
    static class Pipe extends Socket {
        final PipedInputStream input=new PipedInputStream();
        final PipedOutputStream output=new PipedOutputStream();
        public InputStream getInputStream(){return input;}
        public OutputStream getOutputStream(){return output;}
        public void setSoTimeout(int ms){}
        public void close()throws IOException{output.close();input.close();}
    }
    static void exchange(boolean same)throws Exception{
        String user=UUID.randomUUID().toString();
        String key=UUID.randomUUID().toString().replace("-","");
        Pipe server=new Pipe(),client=new Pipe();
        server.output.connect(client.input);
        client.output.connect(server.input);
        CompletableFuture<Boolean> handled=CompletableFuture.supplyAsync(()->{
            Lan.user.set(user);
            try(LanWire host=new LanWire(server,null,key)){
                JSONObject request=host.receive(List.of(key));
                if(!user.equals(request.getString("owner")))throw new AssertionError();
                host.answer(new JSONObject().put("ok",true));
                return true;
            }catch(IOException e){
                if(!"account".equals(e.getMessage()))throw new AssertionError(e);
                return false;
            }catch(Exception ex){throw new AssertionError(ex);}
        });
        String account=same?user:UUID.randomUUID().toString();
        Lan.user.set(account);
        try(LanWire phone=new LanWire(client,null,key)){
            JSONObject reply=phone.ask(new JSONObject().put("hello",true));
            if(!same||!reply.getBoolean("ok")||!account.equals(reply.getString("owner")))throw new AssertionError();
            Lan.user.remove();
            try{phone.ask(new JSONObject());throw new AssertionError();}
            catch(IOException e){if(!"account".equals(e.getMessage()))throw e;}
        }catch(EOFException e){if(same)throw e;}
        if(handled.get(5,TimeUnit.SECONDS)!=same)throw new AssertionError();
    }
    public static void main(String[] args)throws Exception{
        exchange(true);
        exchange(false);
        System.out.println("LAN PASS: account binding, mismatched accounts and logout");
    }
}
