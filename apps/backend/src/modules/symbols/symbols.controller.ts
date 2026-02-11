import { Controller, Get, Post, Body } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { SymbolsService } from './symbols.service';

@ApiTags('symbols')
@Controller('symbols')
export class SymbolsController {
  constructor(private symbolsService: SymbolsService) {}

  @Get()
  @ApiOperation({ summary: 'Get active symbols in universe' })
  async getSymbols() {
    return this.symbolsService.getActiveSymbols();
  }

  @Post()
  @ApiOperation({ summary: 'Add or update symbols' })
  async upsertSymbols(@Body() body: { symbols: any[] }) {
    return this.symbolsService.upsertSymbols(body.symbols);
  }
}
