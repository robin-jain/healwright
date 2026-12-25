function sayHello() {
  return "Hello World";
}

let message = sayHello();
console.log(message);
function test( a: any,b : any) :any {return a * b};
let z = test(4, 3);
console.log(z);


const multiply1 =  ( a: number,b : number) => {return a * b};
let z1 = multiply1(4, 3);
console.log(z1);



const multiply11 =  ( a: any ,b: any  ) =>  { return a * b};
let z11 = multiply11(4, 3);
console.log(z11);


const multiply111 =  ( a,b ) =>  a * b;
let z111 = multiply111(4, 3);
console.log(z111);