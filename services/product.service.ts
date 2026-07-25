import { productRepository } from "@/repositories/product.repository";

export const productService = {
  async findAll() {
    return productRepository.findAll();
  },

  async findMenuProducts() {
    const products = await productRepository.findMenuProducts();

    const grouped = products.reduce((acc, product) => {
      const categorySlug = product.category.slug;

      let category = acc.find((c) => c.slug === categorySlug);

      if (!category) {
        category = {
          name: product.category.name,
          slug: product.category.slug,
          products: [],
        };

        acc.push(category);
      }

      category.products.push({
        slug: product.slug,
        name: product.name,
        description: product.description,
        price: product.price,
        imageUrl: product.imageUrl,
      });

      return acc;
    }, [] as {
      name: string;
      slug: string;
      products: {
        slug: string;
        name: string;
        description: string | null;
        price: unknown;
        imageUrl: string | null;
      }[];
    }[]);

    return grouped;
  },
  
  async findById(id: string) {
    return productRepository.findById(id);
  },

  async findBySlug(slug: string) {
    return productRepository.findBySlug(slug);
  },

  async create(data: {
    categoryId: string;
    slug: string;
    name: string;
    description?: string;
    price: number;
    imageUrl?: string;
    displayOrder?: number;
  }) {
    return productRepository.create(data);
  },

  async update(
    id: string,
    data: {
      categoryId?: string;
      slug?: string;
      name?: string;
      description?: string;
      price?: number;
      imageUrl?: string;
      displayOrder?: number;
      isAvailable?: boolean;
      isArchived?: boolean;
    }
  ) {
    return productRepository.update(id, data);
  },
};