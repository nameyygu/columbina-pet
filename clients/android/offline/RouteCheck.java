package cn.moon.pet;
import java.net.*;
class RouteCheck {
 static long now=1;
 static String order="";
 static boolean down=true;
 static String primary()throws Exception{order+="A";if(down)throw new SocketTimeoutException();return "a";}
 static String spare(){order+="B";return "b";}
 public static void main(String[] args)throws Exception{
  Failover f=new Failover(()->now);
  for(int n:new int[]{401,403,404,400,422,200})assert !Failover.transientStatus(n,false);
  for(int n:new int[]{408,429,503,502})assert Failover.transientStatus(n,false)&&!Failover.transientStatus(n,true);
  assert Failover.network(new UnknownHostException());
  assert !Failover.network(new javax.net.ssl.SSLHandshakeException("test"));
  f.run(RouteCheck::primary,RouteCheck::spare,Failover::network);
  down=false;
  f.run(RouteCheck::primary,RouteCheck::spare,Failover::network);
  now+=120000;
  f.run(RouteCheck::primary,RouteCheck::spare,Failover::network);
  assert order.equals("ABBA"):order;
  System.out.println("Android production Failover PASS: timeout, cooldown, restoration, status, refusal, TLS");
 }
}
