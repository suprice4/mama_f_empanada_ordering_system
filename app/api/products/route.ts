import { productService } from "@/services/product.service";

export async function GET() {
  try {
    const products = await productService.findMenuProducts();

    return Response.json(products);
  } catch (error) {
    console.error("Error fetching products:", error);

    return Response.json(
      {
        message: "Internal Server Error",
      },
      {
        status: 500,
      }
    );
  }
}