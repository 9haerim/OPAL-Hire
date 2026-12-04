// 이미지 import 타입(Vite가 파일 경로 문자열로 바꿔 줌)
declare module "*.png" {
  const src: string;
  export default src;
}
